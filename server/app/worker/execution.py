from typing import Any, Callable, Iterator

from app.core import staging

def execute_events(
    *,
    kind: str,
    spec: dict[str, Any],
    bucket: str,
    cancel_check: Callable[[], bool],
    commit_gate: Callable[[bool], bool] | None = None,
    lifecycle=None,
) -> Iterator[dict[str, Any]]:
    """Run one unit of work in this process and return the engine's event stream.

    Args:
        kind (str): `pipeline`, `import` or `export`.
        spec (dict[str, Any]): Run spec (pipeline definition, or key/format/staging_key for import/export).
        bucket (str): Workspace id; scopes the engine's storage and registry.
        cancel_check (Callable[[], bool]): Polled by the engine; True means stop as soon as safely possible.
        commit_gate (Callable[[bool], bool] | None): Asks permission before publishing outputs (see `_CommitGate`).
        lifecycle (EngineLifecycle | None): Engine to use; defaults to the process-wide one, started lazily.
    Returns:
        Iterator[dict[str, Any]]: Progress/terminal events; the work happens while the iterator is consumed.
    """
    if lifecycle is None:
        # Imported at call time to pick up the lifecycle that scope_to_run() swapped in inside a run subprocess.
        from app.core.engine import engine_lifecycle

        lifecycle = engine_lifecycle
        lifecycle.start()

    engine = lifecycle.engine
    # Import: staged upload -> dataset. The local backend reads a file path; S3 reads straight from the staging
    # bucket.
    if kind == "import":
        if staging.is_local():
            return engine.data_resource.import_source(
                key=spec["key"],
                source_kind="file",
                source_params={"format": spec["format"], "path": str(staging.local_path(spec["staging_key"]))},
                bucket=bucket,
                overwrite=spec["overwrite"],
            )
        return engine.data_resource.import_source(
            key=spec["key"],
            source_kind="s3",
            source_params={"format": spec["format"], **staging.s3_reader_params(spec["staging_key"])},
            bucket=bucket,
            overwrite=spec["overwrite"],
        )
    # Export: dataset -> staged file that the user downloads later.
    if kind == "export":
        if staging.is_local():
            return engine.data_resource.export(
                key=spec["key"],
                writer_kind="file",
                writer_params={"path": str(staging.local_path(spec["staging_key"]))},
                format=spec["format"],
                bucket=bucket,
            )
        return engine.data_resource.export(
            key=spec["key"],
            writer_kind="s3",
            writer_params=staging.s3_writer_params(spec["staging_key"]),
            format=spec["format"],
            bucket=bucket,
        )
    # Anything else is a pipeline run.
    return engine.execution.execute(spec=spec, bucket=bucket, cancel_check=cancel_check, commit_gate=commit_gate)
