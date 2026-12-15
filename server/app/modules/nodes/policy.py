# I/O operators that need server-side factories or raw path/dsn/bucket params stay out of the web app: they
# could reach arbitrary files or databases.
UNSAFE_CONTEXT = {"reader_factory", "writer_factory"}
UNSAFE_REQUIRED_FIELDS = {"path", "dsn", "bucket"}

# Manual allow/deny by registry key; takes priority over the rules in is_web_supported.
NODE_VISIBILITY_OVERRIDES: dict[str, bool] = {}

# Hidden from the node palette but still valid in pipelines.
PALETTE_HIDDEN = frozenset({"limit", "explode"})

def is_web_supported(operator_cls) -> bool:
    """Decide whether a node type may be used in the web app.

    Args:
        operator_cls (type): Engine operator class (`registry_key`, `category`, `context`, `required`).
    Returns:
        bool: False for I/O operators that need server-side readers/writers or raw path/dsn/bucket params.
    """
    override = NODE_VISIBILITY_OVERRIDES.get(operator_cls.registry_key)
    if override is not None:
        return override
    if operator_cls.category != "io":
        return True
    if UNSAFE_CONTEXT & set(operator_cls.context):
        return False
    if UNSAFE_REQUIRED_FIELDS & set(operator_cls.required):
        return False
    return True

def is_listed(operator_cls) -> bool:
    """Decide whether a node type is shown in the palette.

    Args:
        operator_cls (type): Engine operator class.
    Returns:
        bool: False for operators kept usable in existing pipelines but hidden from the palette.
    """
    return operator_cls.registry_key not in PALETTE_HIDDEN
