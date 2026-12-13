"""Byte helpers available in both the browser and native Challenge kit."""

import builtins as _builtins
import functools

__all__ = ["hex", "bytes", "xor", "blocks", "concat", "equal", "complement"]


def hex(text):
    if not isinstance(text, str):
        raise TypeError("hex expects hexadecimal text")
    return _builtins.bytes.fromhex(text)


def bytes(value=b""):
    if isinstance(value, (_builtins.bytes, bytearray, memoryview)):
        return _builtins.bytes(value)
    if isinstance(value, (list, tuple)) and all(type(item) is int and 0 <= item <= 255 for item in value):
        return _builtins.bytes(value)
    raise TypeError("bytes expects byte-like data or numbers from 0 to 255")


def _coerce(value, name):
    try:
        return bytes(value)
    except TypeError as cause:
        raise TypeError(f"{name} must be bytes or numbers from 0 to 255") from cause


def xor(*parts):
    if len(parts) < 2:
        raise TypeError("xor needs at least two byte strings")
    values = [_coerce(part, f"argument {index + 1}") for index, part in enumerate(parts)]
    if any(len(value) != len(values[0]) for value in values):
        raise ValueError("xor inputs must have equal lengths")
    return _builtins.bytes(functools.reduce(int.__xor__, column) for column in zip(*values))


def blocks(data, size=16):
    value = _coerce(data, "data")
    if type(size) is not int or size < 1 or len(value) % size:
        raise ValueError("blocks needs a positive size that divides the input length")
    return [value[start:start + size] for start in range(0, len(value), size)]


def concat(*parts):
    return b"".join(_coerce(part, "part") for part in parts)


def equal(left, right):
    return _coerce(left, "left") == _coerce(right, "right")


def complement(data):
    return _builtins.bytes(value ^ 0xFF for value in _coerce(data, "data"))
