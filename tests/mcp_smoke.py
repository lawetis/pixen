"""Real stdio transport, CPU OCR and session isolation; no user screenshots."""

import asyncio
import base64
import io
import json
import os
import sys
import tempfile
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from PIL import Image

from pixen.render import estimate

ROOT = Path("examples").resolve()
FIXTURES = Path("benchmarks/fixtures").resolve()


async def check(client, name, params, code=None):
    result = await asyncio.wait_for(client.call_tool("pixen_" + name, params), 45)
    assert result.structuredContent is None and len(result.content) == 1
    block = result.content[0]
    assert block.type == "text"
    data = json.loads(block.text)
    if code:
        assert result.isError and data["code"] == code and str(ROOT) not in block.text
    else:
        assert not result.isError, data
        assert data["schema_version"] == "0.3"
        assert (
            estimate(block.text)
            == data["estimated_tokens"]
            <= params.get("budget_tokens", 500)
        )
    return data


async def smoke(home):
    params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "pixen.cli", "mcp", "--allow-dir", str(ROOT)],
        env={**os.environ, "PIXEN_HOME": home},
    )
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await asyncio.wait_for(client.initialize(), 15)
        assert sorted(t.name for t in (await client.list_tools()).tools) == [
            "pixen_extract",
            "pixen_region",
        ]
        out = await check(
            client,
            "extract",
            {
                "path": "terminal.png",
                "question": "阻塞错误和端口是什么？",
                "budget_tokens": 128,
            },
        )
        line = out["evidence"][0]
        assert (
            line["text"] == "listen EADDRINUSE: address already in use 127.0.0.1:4173"
        )
        assert line["bbox"][1] > 460 and out["status"] == "ok"
        ids = {"image_id": out["image_id"], "region_id": line["region_id"]}
        assert (await check(client, "region", ids))["evidence"] == [line]
        reread = await check(client, "region", {**ids, "reread": True})
        assert (
            reread["evidence"][0] == line
            and reread["evidence"][1]["source"] == "ocr_crop"
        )
        assert reread == await check(client, "region", {**ids, "reread": True})
        await check(
            client, "extract", {"path": str(ROOT.parent / "logo.svg")}, "PATH_DENIED"
        )
        await check(client, "extract", {"path": "mcp.json"}, "INVALID_IMAGE")
        await check(
            client,
            "extract",
            {"path": "terminal.png", "budget_tokens": 127},
            "BUDGET_INVALID",
        )
        await check(client, "region", {**ids, "region_id": "r99"}, "REGION_NOT_FOUND")
        network = await check(
            client,
            "extract",
            {"path": "settings.png", "question": "网络设置里的保存按钮在哪里？"},
        )
        assert (
            network["evidence"][0]["text"] == "保存"
            and network["evidence"][0]["bbox"][1] > 375
        )
        for name, q in [
            ("settings", "哪个保存按钮是禁用的？"),
            ("clipped", "完整的 Deployment ID 是什么？"),
        ]:
            data = await check(
                client, "extract", {"path": name + ".png", "question": q}
            )
            assert data["status"] == "unknown" and data["unknowns"]
        print(
            "terminal + reread, scoped Save, disabled state, clipped ID and errors: OK"
        )
    async with stdio_client(params) as streams, ClientSession(*streams) as client:
        await client.initialize()
        await check(client, "region", ids, "IMAGE_EXPIRED")
    compact_params = params.model_copy(update={"args": [*params.args, "--compact"]})
    async with (
        stdio_client(compact_params) as streams,
        ClientSession(*streams) as client,
    ):
        await client.initialize()

        async def compact(name, params):
            response = await asyncio.wait_for(client.call_tool(name, params), 45)
            assert not response.isError and response.structuredContent is None
            assert len(response.content) == 1
            block = response.content[0].text
            data = json.loads(block)
            assert data["est"] == estimate(block) <= params.get("budget_tokens", 500)
            return data

        answer = await compact(
            "pixen_extract",
            {
                "path": "terminal.png",
                "question": "What error and port?",
                "budget_tokens": 128,
            },
        )
        assert answer["ocr"] == [[line["region_id"], line["bbox"], line["text"]]]
        detail = await compact(
            "pixen_region",
            {
                "image_id": answer["image_id"],
                "region_id": line["region_id"],
                "reread": True,
            },
        )
        assert (
            detail["ocr"] == answer["ocr"] and detail["crop"][0][0] == line["region_id"]
        )
        # Explicit L3 visual crop returns TextContent + ImageContent (cropped PNG).
        visual = await asyncio.wait_for(
            client.call_tool(
                "pixen_region",
                {
                    "image_id": answer["image_id"],
                    "region_id": line["region_id"],
                    "include_image": True,
                },
            ),
            45,
        )
        assert not visual.isError and len(visual.content) == 2
        assert visual.content[0].type == "text" and visual.content[1].type == "image"
        assert visual.content[1].mimeType == "image/png"
        vmeta = json.loads(visual.content[0].text)
        png_bytes = base64.b64decode(visual.content[1].data)
        with Image.open(io.BytesIO(png_bytes)) as cropped:
            assert list(cropped.size) == vmeta["crop_size"]
            assert cropped.width < 1130 and cropped.height < 590

        # Arbitrary bbox query works and out-of-bounds bbox returns REGION_NOT_FOUND.
        bbox_res = await compact(
            "pixen_region",
            {
                "image_id": answer["image_id"],
                "bbox": line["bbox"],
                "reread": True,
            },
        )
        assert bbox_res["crop"][0][2] == detail["crop"][0][2]
        await check(
            client,
            "region",
            {"image_id": answer["image_id"], "bbox": [0, 0, 5000, 5000]},
            "REGION_NOT_FOUND",
        )
        await check(client, "region", ids, "IMAGE_EXPIRED")
        print("compact extract + reread + L3 crop + bbox and session isolation: OK")

    # Multi-directory --allow-dir supports reading from both roots while blocking outside files.
    multi_params = params.model_copy(
        update={
            "args": [
                "-m",
                "pixen.cli",
                "mcp",
                "--allow-dir",
                str(ROOT),
                "--allow-dir",
                str(FIXTURES),
                "--compact",
            ]
        }
    )
    async with (
        stdio_client(multi_params) as streams,
        ClientSession(*streams) as client,
    ):
        await client.initialize()
        r1 = await asyncio.wait_for(
            client.call_tool(
                "pixen_extract",
                {"path": "terminal.png", "question": "What error and port?"},
            ),
            45,
        )
        r2 = await asyncio.wait_for(
            client.call_tool(
                "pixen_extract",
                {"path": "editor-00.png", "question": "What is the timeout?"},
            ),
            45,
        )
        assert not r1.isError and "4173" in r1.content[0].text
        assert not r2.isError and "1000" in r2.content[0].text
        await check(
            client, "extract", {"path": str(ROOT.parent / "logo.svg")}, "PATH_DENIED"
        )
        print("multi-dir allowlist and natural phrasing: OK")
    assert not list(Path(home).iterdir())
    print("restart invalidates IDs; no cache files: OK")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home:
        asyncio.run(smoke(home))
