"""A tiny stand-in for the GenLayer SDK, for logic tests only.

It lets tests/test_logic.py import contracts/riddle_vault.py with
plain `python3` (no GenVM, no gltest, no network) so the module-level pure
functions can be tested: commitment, sanitising, injection phrase scan, verdict
validation, winner derivation, the validator's agreement rule and the
forfeit split.

It is NOT GenVM and it does not run the contract class. The contract's
methods are covered by tests/test_riddle_vault.py through gltest.
"""
import importlib.util
import sys
import types
import typing
from pathlib import Path

CONTRACT = Path(__file__).resolve().parent.parent / "contracts" / "riddle_vault.py"


class u256(int):
    pass


class Address:
    def __init__(self, value):
        if isinstance(value, str):
            value = bytes.fromhex(value[2:] if value.startswith("0x") else value)
        self.as_bytes = bytes(value)


class TreeMap(dict):
    def __class_getitem__(cls, item):
        return typing.Annotated[cls, item]


class UserError(Exception):
    pass


def _passthrough(fn):
    return fn


def load():
    """Import the contract module against this stub and return it."""
    write = _passthrough
    write.payable = _passthrough
    gl = types.SimpleNamespace(
        Contract=object,
        public=types.SimpleNamespace(view=_passthrough, write=write),
        message_raw={},
        vm=types.SimpleNamespace(UserError=UserError),
        # gl.evm.contract_interface: the decorator for an account proxy. The
        # logic tests never send GEN, so the decorated class is returned as is.
        evm=types.SimpleNamespace(contract_interface=lambda declaration: declaration),
    )
    stub = types.ModuleType("genlayer")
    stub.gl = gl
    stub.u256 = u256
    stub.Address = Address
    stub.TreeMap = TreeMap
    stub.__all__ = ["gl", "u256", "Address", "TreeMap"]

    previous = sys.modules.get("genlayer")
    sys.modules["genlayer"] = stub
    try:
        spec = importlib.util.spec_from_file_location("riddle_vault_under_test", CONTRACT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        if previous is None:
            del sys.modules["genlayer"]
        else:
            sys.modules["genlayer"] = previous
    return module
