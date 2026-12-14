"""End-to-end SDK client, isolated cache; never reads the user's screenshots."""

import asyncio
import os
import sys
import tempfile
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def smoke(home):
    root = Path("desktop/public/samples").resolve()
    params = StdioServerParameters(
        command=sys.executable,
        args=["-m", "pixen.cli", "mcp", "--allow-dir", str(root)],
        env={**os.environ, "PIXEN_HOME": home},
    )
    async with (
        stdio_client(params) as (read, write),
        ClientSession(read, write) as client,
    ):
        await asyncio.wait_for(client.initialize(), 15)
        print("initialized")
        print([tool.name for tool in (await client.list_tools()).tools])
        result = await client.call_tool(
            "image_inspect", {"path": str(root / "terminal.png")}
        )
        print(result.content[0].text, result.structuredContent)
        assert (
            not result.isError and result.structuredContent["estimated_tokens"] <= 500
        )
        key = result.structuredContent["image_id"]
        assert "5173" in result.content[0].text
        for tool, data in [
            ("query", {"question": "port"}),
            ("region", {"region_id": "r1"}),
            ("complete", {"region_id": "r1"}),
        ]:
            result = await client.call_tool("image_" + tool, {"image_id": key, **data})
            print(
                tool, result.content[0].text.splitlines()[:2], result.structuredContent
            )
            assert not result.isError
        bad = await client.call_tool(
            "image_inspect", {"path": str(Path("logo.svg").resolve())}
        )
        assert bad.isError and "PATH_DENIED" in bad.content[0].text
        print("PATH_DENIED OK")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as home:
        asyncio.run(smoke(home))
