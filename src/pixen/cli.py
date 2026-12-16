import argparse
import asyncio
import sys

from .core import doctor
from .evidence import Session
from .render import compact_json
from .schemas import Error


def parser():
    p = argparse.ArgumentParser(
        prog="pixen", description="Find visible screenshot evidence on your CPU."
    )
    sub = p.add_subparsers(dest="command", required=True)
    a = sub.add_parser(
        "extract", help="Index a local image, answer a question or revisit a region."
    )
    a.add_argument("path")
    choice = a.add_mutually_exclusive_group()
    choice.add_argument("--question", default="")
    choice.add_argument("--region", metavar="ID")
    a.add_argument(
        "--reread", action="store_true", help="Run one crop pass on --region."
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
    m = sub.add_parser("mcp", help="Start a stdio session, scoped to one directory.")
    m.add_argument("--allow-dir", required=True)
    m.add_argument(
        "--compact",
        action="store_true",
        help="Use compact JSON for both tools in this session.",
    )
    return p


def run(args):
    if args.command == "doctor":
        return doctor()
    if args.command == "models":
        from .engines import ocr_model

        ocr_model()
        return {**doctor(), "weights_verified": True}
    if args.command == "serve":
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
    session = Session()
    try:
        return session.extract(
            args.path,
            args.question,
            int(args.budget),
            region_id=args.region,
            reread=args.reread,
            compact=args.compact,
        )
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
            print(compact_json(result))
    except Error as exc:
        print(compact_json(exc.data), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
