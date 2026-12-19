import argparse
import asyncio
import json
import os
import stat
import sys

from .schemas import Error


def _compact_json(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def _parse_bbox(raw: str) -> tuple[int, int, int, int]:
    parts = [p.strip() for p in raw.split(",")]
    if len(parts) != 4 or any(not p.isdecimal() for p in parts):
        raise Error(
            "INVALID_ARGUMENT", "Use --bbox x1,y1,x2,y2 with non-negative integers."
        )
    return tuple(int(p) for p in parts)


def _read_clipboard(session) -> bytes:
    from PIL import Image, ImageGrab

    from . import engines

    try:
        grabbed = ImageGrab.grabclipboard()
    except Exception as exc:
        raise Error(
            "INVALID_IMAGE", "Unable to read an image from the local clipboard."
        ) from exc
    if isinstance(grabbed, Image.Image):
        if grabbed.width * grabbed.height > engines.MAX_PIXELS:
            raise Error("IMAGE_TOO_LARGE", "Clipboard image exceeds 40 MP.")
        data = engines.encode(grabbed.convert("RGB"), "PNG")
        if len(data) > engines.MAX_SIZE:
            raise Error("IMAGE_TOO_LARGE", "Clipboard image exceeds 25 MiB.")
        return data
    if isinstance(grabbed, list) and len(grabbed) == 1 and isinstance(grabbed[0], str):
        return session.files.read(grabbed[0])
    raise Error("INVALID_IMAGE", "No image found on the clipboard.")


def _write_crop(dest: str, data: bytes):
    from .ingest import _absolute, _check, denied

    try:
        target = _absolute(dest)
        parent = target.parent
        info = _check(parent)
        if not stat.S_ISDIR(info.st_mode):
            raise denied()
        if os.path.lexists(target):
            tinfo = _check(target)
            if not stat.S_ISREG(tinfo.st_mode):
                raise denied()
        target.write_bytes(data)
    except Error:
        raise
    except (OSError, ValueError, RuntimeError) as exc:
        raise denied() from exc


def parser():
    p = argparse.ArgumentParser(
        prog="pixen", description="Find visible screenshot evidence on your CPU."
    )
    sub = p.add_subparsers(dest="command", required=True)
    a = sub.add_parser(
        "extract", help="Index a local image, answer a question or revisit a region."
    )
    a.add_argument("path", nargs="?", help="Local image path (omit with --clipboard).")
    a.add_argument(
        "--clipboard",
        action="store_true",
        help="Read the screenshot directly from the local clipboard.",
    )
    choice = a.add_mutually_exclusive_group()
    choice.add_argument("--question", default="")
    choice.add_argument("--region", metavar="ID")
    choice.add_argument("--bbox", metavar="X1,Y1,X2,Y2")
    a.add_argument(
        "--reread", action="store_true", help="Run one crop pass on --region or --bbox."
    )
    a.add_argument(
        "--save-crop",
        metavar="FILE",
        help="Save the padded PNG crop of --region or --bbox for visual inspection.",
    )
    a.add_argument(
        "--budget", default="500", help="Estimated token budget, 128 to 2000."
    )
    output = a.add_mutually_exclusive_group()
    output.add_argument(
        "--json", action="store_true", help="Emit the full JSON schema (default)."
    )
    output.add_argument(
        "--compact",
        action="store_true",
        help="Group evidence by source as [region_id, bbox, text] rows.",
    )
    sub.add_parser("doctor", help="Check the local CPU stack.")
    sub.add_parser("serve", help="Private bridge for the desktop preview.")
    model = sub.add_parser("models")
    model.add_argument("action", choices=["init"])
    model.add_argument("--profile", choices=["cpu"], default="cpu")
    m = sub.add_parser(
        "mcp", help="Start a stdio session, scoped to one or more local directories."
    )
    m.add_argument(
        "--allow-dir",
        action="append",
        required=True,
        help="Allowed local directory (repeat to allow multiple directories).",
    )
    m.add_argument(
        "--compact",
        action="store_true",
        help="Use compact JSON for both tools in this session.",
    )
    return p


def run(args):
    if args.command == "doctor":
        from .core import doctor

        return doctor()
    if args.command == "models":
        from .core import doctor
        from .engines import ocr_model

        ocr_model()
        return {**doctor(), "weights_verified": True}
    if args.command == "serve":
        from .core import doctor
        from .desktop import serve

        if doctor()["cpu_ready"]:
            from .engines import ocr_model

            ocr_model()
        return serve()
    if args.command == "mcp":
        from .mcp_server import serve

        return asyncio.run(serve(args.allow_dir, compact=args.compact))
    if not args.budget.isdecimal() or len(args.budget) > 4:
        raise Error("BUDGET_INVALID", "Use an integer budget between 128 and 2000.")
    if bool(args.path) == bool(args.clipboard):
        raise Error(
            "INVALID_ARGUMENT", "Provide either an image path or --clipboard."
        )
    bbox = _parse_bbox(args.bbox) if args.bbox else None
    include_image = bool(args.save_crop)
    from .evidence import Session

    session = Session()
    try:
        if args.clipboard:
            raw = _read_clipboard(session)
            result, png = session.extract_bytes_with_image(
                raw,
                args.question,
                int(args.budget),
                region_id=args.region,
                bbox=bbox,
                reread=args.reread,
                include_image=include_image,
                compact=args.compact,
            )
        else:
            result, png = session.extract_with_image(
                args.path,
                args.question,
                int(args.budget),
                region_id=args.region,
                bbox=bbox,
                reread=args.reread,
                include_image=include_image,
                compact=args.compact,
            )
        if args.save_crop and png is not None:
            _write_crop(args.save_crop, png)
        return result
    finally:
        session.close()


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    args = parser().parse_args()
    try:
        result = run(args)
        if result is not None:
            print(_compact_json(result))
    except Error as exc:
        print(_compact_json(exc.data), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
