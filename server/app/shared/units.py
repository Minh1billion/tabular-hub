def format_bytes(value: int | float) -> str:
    """Format a byte count for human-readable messages.

    Args:
        value (int | float): Size in bytes.
    Returns:
        str: e.g. "512 B" or "1.5 MB" (binary units, 1024 per step, no decimals for bytes).
    """
    units = ("B", "KB", "MB", "GB", "TB")
    size = float(value)
    index = 0
    while size >= 1024 and index < len(units) - 1:
        size /= 1024
        index += 1
    return f"{size:.0f} {units[index]}" if index == 0 else f"{size:.1f} {units[index]}"
