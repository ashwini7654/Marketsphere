"""Standalone CLI wrapper for MarketSphere pricing-feed engines and AI pipeline."""

import argparse
from pathlib import Path

from app.engines.feeds import process_feed_csv, process_feed_json
from app.pipeline.knowledge import (
    PipelineCheckpoint,
    load_jsonl_records,
    run_knowledge_pipeline,
)


def main() -> None:
    parser = argparse.ArgumentParser(description="MarketSphere Pricing & Feed CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    feed_cmd = sub.add_parser("normalize-feed", help="Normalize a CSV or JSON feed file")
    feed_cmd.add_argument("path", type=Path)
    feed_cmd.add_argument("--format", choices=["csv", "json"], default="csv")

    pipe_cmd = sub.add_parser("run-pipeline", help="Run AI knowledge pipeline on JSONL")
    pipe_cmd.add_argument("path", type=Path)
    pipe_cmd.add_argument("--checkpoint", type=Path, default=None)

    args = parser.parse_args()

    if args.command == "normalize-feed":
        text = args.path.read_text(encoding="utf-8")
        res = process_feed_csv(text) if args.format == "csv" else process_feed_json(text)
        print(res.model_dump_json(indent=2))
    elif args.command == "run-pipeline":
        records, parse_errors = load_jsonl_records(args.path)
        checkpoint = (
            PipelineCheckpoint.load(args.checkpoint)
            if args.checkpoint is not None
            else PipelineCheckpoint()
        )
        report = run_knowledge_pipeline(records, checkpoint=checkpoint)
        report.errors.extend(parse_errors)
        if args.checkpoint is not None:
            PipelineCheckpoint(
                embedding_version=report.embedding_version,
                processed_hashes=report.checkpoint_hashes,
            ).save(args.checkpoint)
        print(report.model_dump_json(indent=2))


if __name__ == "__main__":
    main()
