"""Real stdio transport, CPU OCR and session isolation; no user screenshots."""

import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from pixen.render import estimate

ROOT = Path("examples").resolve()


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
        await check(client, "region", ids, "IMAGE_EXPIRED")
        print("compact extract + reread and session isolation: OK")
    assert not list(Path(home).iterdir())
    print("restart invalidates IDs; no cache files: OK")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home:
        asyncio.run(smoke(home))
