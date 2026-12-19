"""Authenticated single-user desktop bridge. No static file or URL loading."""

import asyncio
import json
import os
import secrets
import socket
import sys
import threading
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import uvicorn
from fastapi import FastAPI, Request, Response
from fastapi import Query as QueryParam
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import engines
from .core import Pixen, doctor
from .ocr import scan
from .rank import select
from .regions import arrange, visual_crop
from .render import render_evidence
from .schemas import BBox, Config, Error

ORIGINS = [
    "http://127.0.0.1:1420",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
]


class Query(BaseModel):
    question: str = Field(default="", max_length=2000)
    budget_tokens: int = Field(default=500, ge=128, le=4000)
    mode: Literal["compact", "standard"] = "compact"
    bbox: BBox | None = None
    region_id: str | None = None
    enhance: bool = False
    literal: bool = False


class EvidenceQuery(BaseModel):
    question: str = Field(default="", max_length=2000)
    budget_tokens: int = Field(default=500, ge=128, le=2000)


class EvidenceReread(BaseModel):
    region_id: str = Field(min_length=1, max_length=64)
    budget_tokens: int = Field(default=500, ge=128, le=2000)


def create_app(secret, engine=None):
    pix = engine or Pixen()
    store = pix.store
    tasks = {}
    crops: OrderedDict[tuple[str, str], object] = OrderedDict()
    crops_lock = threading.Lock()

    @asynccontextmanager
    async def lifespan(_):
        async def cleanup():
            while True:
                await run_in_threadpool(store.history)
                await asyncio.sleep(900)

        task = asyncio.create_task(cleanup())
        yield
        task.cancel()

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    @app.middleware("http")
    async def authorize(request, call_next):
        origin = request.headers.get("origin")
        if origin and origin not in ORIGINS:
            return Response(status_code=403)
        if request.method != "OPTIONS":
            if not secrets.compare_digest(
                request.headers.get("authorization", "").encode(),
                f"Bearer {secret}".encode(),
            ):
                return Response(status_code=401)
            if int(request.headers.get("content-length", "0")) > engines.MAX_SIZE:
                return JSONResponse(
                    {"message": "图片超过 25 MiB", "code": "IMAGE_TOO_LARGE"}, 413
                )
        res = await call_next(request)
        res.headers["Cache-Control"] = "no-store"
        return res

    app.add_middleware(
        CORSMiddleware,
        allow_origins=ORIGINS,
        allow_methods=["GET", "POST", "DELETE", "PUT"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.exception_handler(Error)
    async def error_handler(request, exc):
        return JSONResponse(exc.data, 400)

    @app.get("/status")
    def status():
        exe = Path(sys.executable).parent / (
            "pixen.exe" if os.name == "nt" else "pixen"
        )
        return {
            **doctor(),
            "config": store.config(),
            "command": str(exe) if exe.exists() else "pixen",
            "cache": str(store.dir),
        }

    @app.put("/settings")
    def settings(cfg: Config):
        if cfg.directory:
            d = engines.local(cfg.directory)
            if not d.is_dir():
                raise Error("PATH_DENIED", "请选择本机目录")
            cfg.directory = str(d)
        store.configure(cfg)
        return cfg

    @app.get("/history")
    def history(q: str = "", limit: int | None = QueryParam(None, ge=1)):
        return store.history(q, limit)

    @app.delete("/history")
    def clear():
        store.delete()
        with crops_lock:
            crops.clear()
        return True

    @app.delete("/history/{key}")
    def delete(key: str):
        store.delete(key)
        with crops_lock:
            for item in [k for k in crops if k[0] == key]:
                crops.pop(item, None)
        return True

    @app.get("/image/{key}")
    def original(key: str, thumb: bool = False):
        data = store.get(key, field="thumb" if thumb else "original")
        mime = (
            "image/png"
            if data.startswith(b"\x89PNG")
            else "image/webp"
            if data.startswith(b"RIFF")
            else "image/jpeg"
        )
        return Response(
            data, media_type=mime, headers={"X-Content-Type-Options": "nosniff"}
        )

    @app.get("/document/{key}")
    def document(key: str):
        return store.get(key)

    @app.post("/evidence/{key}")
    def evidence(key: str, query: EvidenceQuery):
        # Reuse the desktop OCR index and IDs. No file access or MCP session.
        doc = store.get(key)
        lines = arrange(doc.regions, doc.size, keep_ids=True)
        chosen, missing = select(lines, query.question)
        return render_evidence(
            key,
            chosen,
            missing,
            query.budget_tokens,
            compact=True,
            redact=store.config().mask,
        )

    @app.post("/evidence/{key}/reread")
    def evidence_reread(key: str, query: EvidenceReread):
        doc = store.get(key)
        lines = arrange(doc.regions, doc.size, keep_ids=True)
        line = next((r for r in lines if r.region_id == query.region_id), None)
        if line is None:
            raise Error("REGION_NOT_FOUND", "区域不存在")
        cache_key = (key, query.region_id)
        with crops_lock:
            cached = cache_key in crops
            reading = crops.get(cache_key)
            if cached:
                crops.move_to_end(cache_key)
        if not cached:
            raw = store.get(key, field="original")
            reading = scan(raw, line.bbox)
            with crops_lock:
                crops[cache_key] = reading
                crops.move_to_end(cache_key)
                while len(crops) > 64:
                    crops.popitem(last=False)
        return render_evidence(
            key,
            [line],
            [],
            query.budget_tokens,
            reread=True,
            crop=reading,
            compact=True,
            redact=store.config().mask,
        )

    @app.get("/evidence/{key}/crop")
    def evidence_crop(key: str, region_id: str = QueryParam(..., min_length=1, max_length=64)):
        doc = store.get(key)
        target = next((r for r in doc.regions if r.id == region_id), None)
        if target is None:
            raise Error("REGION_NOT_FOUND", "区域不存在")
        image = engines.decode(store.get(key, field="original"))
        tile, _ = visual_crop(image, target.bbox)
        return Response(
            engines.encode(tile, "PNG"),
            media_type="image/png",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    @app.post("/context/{key}")
    def context(key: str, query: Query):
        return pix.context(key, **query.model_dump())

    @app.post("/import/{job}")
    async def upload(job: str, request: Request, name: str):
        cancel = tasks[job] = threading.Event()
        try:
            data = bytearray()
            async for block in request.stream():
                if len(data) + len(block) > engines.MAX_SIZE:
                    raise Error("IMAGE_TOO_LARGE", "图片超过 25 MiB")
                data.extend(block)
            doc, hit = await run_in_threadpool(
                pix.ingest, bytes(data), name, cancel=cancel
            )
            return {"document": doc, "cached": hit}
        finally:
            tasks.pop(job, None)

    @app.delete("/jobs/{job}")
    def cancel(job: str):
        if event := tasks.get(job):
            event.set()
        return True

    @app.post("/capture")
    def capture():
        try:
            from PIL import ImageGrab

            image = ImageGrab.grab()
        except Exception as exc:
            raise Error(
                "CAPTURE_FAILED",
                "请检查系统屏幕录制权限，或使用 Win + Shift + S 后粘贴",
            ) from exc
        return Response(engines.encode(image), media_type="image/png")

    return app


def serve():
    secret = secrets.token_urlsafe(32)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen(64)
        port = sock.getsockname()[1]
        server = uvicorn.Server(
            uvicorn.Config(create_app(secret), access_log=False, log_level="error")
        )

        def parent():
            while sys.stdin.buffer.read(1):
                pass
            server.should_exit = True

        threading.Thread(target=parent, daemon=True).start()
        print(
            json.dumps({"url": f"http://127.0.0.1:{port}", "token": secret}), flush=True
        )
        server.run(sockets=[sock])
