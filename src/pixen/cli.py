import argparse
import json
import sys

from .core import Pixen, doctor
from .schemas import Error


def parser():
    p = argparse.ArgumentParser(prog="pixen")
    sub = p.add_subparsers(dest="command", required=True)
    for name in ("inspect", "query", "region", "complete"):
        a = sub.add_parser(name)
        a.add_argument("path" if name == "inspect" else "image_id")
        if name == "query":
            a.add_argument("question")
        else:
            a.add_argument("--question", default="")
        if name in ("region", "complete"):
            group = a.add_mutually_exclusive_group(required=True)
            group.add_argument("region_id", nargs="?")
            group.add_argument("--bbox", nargs=4, type=int)
        if name != "inspect":
            a.add_argument("--enhance", action="store_true")
        a.add_argument(
            "--mode",
            choices=["compact", "standard"],
            default="standard" if name == "region" else "compact",
        )
        a.add_argument("--budget", type=int, default=500)
        a.add_argument("--json", action="store_true")
        if name == "inspect":
            a.add_argument(
                "--full",
                action="store_true",
                help="Return unredacted full OCR evidence as JSON, outside the compact budget.",
            )
    sub.add_parser("doctor")
    sub.add_parser("serve")
    model = sub.add_parser("models")
    model.add_argument("action", choices=["init"])
    model.add_argument("--profile", choices=["cpu"], default="cpu")
    c = sub.add_parser("cache")
    c.add_argument("action", choices=["clear", "list", "delete"])
    c.add_argument("id", nargs="?")
    m = sub.add_parser("mcp")
    m.add_argument("--allow-dir", required=True)
    m.add_argument("--allow-desktop", action="store_true")
    return p


def run(args):
    cmd = args.command
    if cmd == "doctor":
        return doctor()
    if cmd == "models":
        from .engines import ocr_model

        ocr_model()
        return doctor()
    if cmd in ("serve", "mcp") and doctor()["cpu_ready"]:
        # Windows: load native DLLs before the stdin reader can hold a CRT lock.
        from .engines import ocr_model

        ocr_model()
    if cmd == "serve":
        from .desktop import serve

        return serve()
    if cmd == "mcp":
        from .mcp_server import server

        return server(args.allow_dir, args.allow_desktop).run(transport="stdio")
    engine = Pixen()
    if cmd == "cache":
        if args.action == "list":
            return engine.store.history()
        if args.action == "delete" and not args.id:
            raise Error("IMAGE_EXPIRED", "请指定 image_id")
        engine.store.delete(args.id if args.action == "delete" else None)
        return {"deleted": True}
    if not 128 <= args.budget <= 4000:
        raise Error("BUDGET_INVALID", "预算应为 128–4000")
    if cmd == "inspect":
        output = engine.inspect(args.path, args.question, args.budget, args.mode)
        if args.full:
            args.json = True
            return engine.store.get(output["image_id"]).model_dump()
        return output
    return engine.context(
        args.image_id,
        args.question,
        args.budget,
        getattr(args, "region_id", None),
        getattr(args, "bbox", None),
        args.enhance or cmd == "complete",
        args.mode,
    )


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    args = parser().parse_args()
    try:
        result = run(args)
        if result is not None:
            if getattr(args, "json", True):
                print(json.dumps(result, ensure_ascii=False, separators=(",", ":")))
            else:
                print(result["markdown"])
                if result.get("truncated"):
                    print(f"… next: {result.get('next_region', 'query')}")
                for warning in result.get("warnings", []):
                    print(warning, file=sys.stderr)
    except Error as exc:
        print(json.dumps(exc.data, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
