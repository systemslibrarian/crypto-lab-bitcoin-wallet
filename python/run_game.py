#!/usr/bin/env python3
"""Run your program against fresh games on your own computer and count the wins.

    python3 run_game.py starters/build_input.py
    python3 run_game.py solutions/checksum_alternate.py --trials 20

As on the page, your program runs in a separate Python process. It receives an
oracle with the method info and nothing else: the game and its checks stay in
this process. Each game may take at most 4 seconds, and the first broken rule
ends the whole run, even when your program catches the error.
"""

import argparse
import inspect
import json
import math
import os
import queue
import subprocess
import sys
import threading
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
TIME_LIMIT = 4.0          # seconds per game, as on the page
START_LIMIT = 60.0        # seconds for the separate Python process to start
MAX_TRIALS = 10_000
SAFE_INT = 2**53 - 1
BYTES_TAG = "__bytes__"
ENTRY_POINTS = ("adversary", "forge", "recover", "predict", "build_input", "attack")
METHODS = ("info",)
PENDING_MESSAGE = "Await every oracle.info call before returning your result."
NOTHING_MESSAGE = 'build_input() finished without returning anything. End it with return and the new phrase as bytes, for example return " ".join(words).encode("utf-8").'
ENTRY_MESSAGE = "Define def build_input() -> bytes: at the top level of your program."
EXIT_MESSAGE = "Your program called exit(). Return the new phrase as bytes instead."
ENDED_MESSAGE = "Your program ended its Python process. Return the new phrase as bytes instead."
INVALID_MESSAGE = "The Python runner sent an invalid oracle request."


# --- the separate process that runs your program ----------------------------

class StudentError(Exception):
    """An error whose message is already written for the student."""


def as_sent(value, depth=0):
    """Copy a value the way the page sends it: plain Python types only, bytes as hex."""
    if depth > 8:
        raise StudentError("Your value is nested too deeply (more than 8 levels).")
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, str):
        return str.__str__(value)
    if isinstance(value, int):
        number = int.__int__(value)
        if abs(number) > SAFE_INT:
            raise StudentError(f"The number {number} is too large to send; send bytes instead, e.g. value.to_bytes(16, 'big').")
        return number
    if isinstance(value, float):
        number = float.__float__(value)
        if not math.isfinite(number):
            raise StudentError("Numbers sent to the lab must be finite.")
        return number
    if isinstance(value, (bytes, bytearray, memoryview)):
        return {BYTES_TAG: bytes(memoryview(value)).hex()}
    if isinstance(value, (list, tuple)):
        return [as_sent(item, depth + 1) for item in list.__iter__(list(value))]
    if isinstance(value, dict):
        out = {}
        for key, item in dict.items(value):
            if not isinstance(key, str) or key == BYTES_TAG:
                raise StudentError("Dictionary keys must be plain strings, such as 'message' and 'tag'.")
            out[str.__str__(key)] = as_sent(item, depth + 1)
        return out
    if inspect.iscoroutine(value):
        value.close()
        raise StudentError("You passed or returned a coroutine. In an async program, write await before every oracle call.")
    raise StudentError(f"The lab cannot send a value of type {type(value).__name__}. Use bytes, int, str, list or dict.")


def from_wire(value):
    """Turn a JSON value back into Python values; {"__bytes__": hex} becomes bytes."""
    if isinstance(value, list):
        return [from_wire(item) for item in value]
    if isinstance(value, dict):
        if set(value) == {BYTES_TAG} and isinstance(value[BYTES_TAG], str):
            return bytes.fromhex(value[BYTES_TAG])
        return {key: from_wire(item) for key, item in value.items()}
    return value


def child_main():
    """Run the program once per game and reach the game only through JSON lines."""
    import asyncio
    import io

    from labkit import helpers

    # The protocol uses copies of the original stdin and stdout. Your print()
    # goes to the terminal (stderr), and input() reads nothing.
    link_in = os.fdopen(os.dup(0), "r", encoding="utf-8")
    link_out = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    sys.stdin = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")
    sys.stdout = sys.stderr

    def send(message):
        link_out.write(json.dumps(message) + "\n")
        link_out.flush()

    def receive():
        line = link_in.readline()
        if not line:
            raise SystemExit(0)
        return json.loads(line)

    compiled = {}

    def play_one(source, filename):
        failures = []
        pending = set()

        def call(*arguments):
            # The first broken rule ends the game, even when your program catches the error.
            if failures:
                raise failures[0]
            try:
                # As on the page: one argument arrives as itself, none or several arrive as a list.
                argument = arguments[0] if len(arguments) == 1 else list(arguments)
                send({"type": "query", "method": "info", "argument": as_sent(argument)})
                reply = receive()
                if not reply.get("ok"):
                    raise StudentError(str(reply.get("message", "The oracle failed.")))
                return from_wire(reply["value"])
            except BaseException as error:
                failures.append(error)
                raise

        def call_later(*arguments):
            async def complete():
                try:
                    return call(*arguments)
                finally:
                    pending.discard(awaitable)

            awaitable = complete()
            pending.add(awaitable)
            return awaitable

        class Oracle:
            """Your view of the game: the method info and nothing else."""

            __slots__ = ()

            def info(self, *arguments):
                """info(None) -> {"original_phrase": twelve words in one text, "wordlist": the 2,048 words}. Once per game."""
                return call(*arguments)

            def __getattr__(self, name):
                raise AttributeError(f"The oracle has no method {name!r}. This game offers: info.")

            def __setattr__(self, name, value):
                raise AttributeError("The oracle is read-only.")

            def __dir__(self):
                return list(METHODS)

            def __repr__(self):
                return "<oracle: info>"

        class AsyncOracle(Oracle):
            __slots__ = ()

            def info(self, *arguments):
                """In an async program: public = await oracle.info(None)."""
                return call_later(*arguments)

        try:
            if source not in compiled:
                compiled[source] = compile(source, filename, "exec")
            namespace = {"__name__": "__student__"}
            namespace.update({name: getattr(helpers, name) for name in helpers.__all__})
            exec(compiled[source], namespace)
            entry = next((name for name in ENTRY_POINTS if callable(namespace.get(name))), None)
            if entry is None:
                raise StudentError(ENTRY_MESSAGE)
            program = namespace[entry]
            asynchronous = inspect.iscoroutinefunction(program)
            oracle = AsyncOracle() if asynchronous else Oracle()
            namespace["oracle"] = oracle
            answer = program() if entry == "build_input" and not inspect.signature(program).parameters else program(oracle)
            if inspect.iscoroutine(answer):  # a program that starts with "async def"
                answer = asyncio.run(answer)
            if failures:
                raise failures[0]
            if pending:
                raise StudentError(PENDING_MESSAGE)
            if answer is None:
                raise StudentError(NOTHING_MESSAGE)
            return {"type": "done", "ok": True, "result": as_sent(answer)}
        except SystemExit:
            return {"type": "done", "ok": False, "message": EXIT_MESSAGE}
        except BaseException as error:  # KeyboardInterrupt ends the game too
            if not isinstance(error, StudentError):
                traceback.print_exception(type(error), error, error.__traceback__)
            return {"type": "done", "ok": False, "message": str(error)[:500] or type(error).__name__}
        finally:
            for awaitable in tuple(pending):
                if inspect.getcoroutinestate(awaitable) == inspect.CORO_CREATED:
                    awaitable.close()

    send({"type": "ready"})
    while True:
        message = receive()
        if message.get("type") != "run":
            return
        send(play_one(message["source"], message.get("filename", "<your program>")))


# --- this process: it holds every game ---------------------------------------

def _lab():
    import oracle as lab  # only this process imports the game

    return lab


class GameStopped(Exception):
    """A game ended as an error. The run stops, and the game is not counted as a loss."""


class Runner:
    """One separate Python process for a batch, as the page keeps one Python worker."""

    def __init__(self, source, filename="<your program>", time_limit=TIME_LIMIT):
        self.source = source
        self.filename = str(filename)
        self.time_limit = time_limit
        self.process = subprocess.Popen(
            [sys.executable, str(HERE / "run_game.py"), "--child"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=str(HERE),
            text=True, encoding="utf-8", bufsize=1,
        )
        self.lines = queue.Queue()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()
        if self._next(START_LIMIT, "Python did not start.").get("type") != "ready":
            self._stop("The separate Python process did not start correctly.")

    def _read(self):
        for line in self.process.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def _stop(self, message):
        self.close()
        raise GameStopped(message)

    def _next(self, seconds, late):
        try:
            line = self.lines.get(timeout=max(0.0, seconds))
        except queue.Empty:
            self._stop(late)
        if line is None:
            self._stop(ENDED_MESSAGE)
        try:
            message = json.loads(line)
        except ValueError:
            self._stop(INVALID_MESSAGE)
        if not isinstance(message, dict):
            self._stop(INVALID_MESSAGE)
        return message

    def _send(self, message):
        try:
            self.process.stdin.write(json.dumps(message) + "\n")
            self.process.stdin.flush()
        except (BrokenPipeError, OSError, ValueError):
            self._stop(ENDED_MESSAGE)

    def play(self, game, source=None):
        """Run the program (or source) once against game and return the game's result."""
        deadline = time.monotonic() + self.time_limit
        late = f"Your program took longer than {self.time_limit:g} seconds in one game. The Python process was stopped."
        self._send({"type": "run", "source": self.source if source is None else source, "filename": self.filename})
        while True:
            message = self._next(deadline - time.monotonic(), late)
            if message.get("type") == "query" and message.get("method") in METHODS:
                try:
                    value = getattr(game, message["method"])(from_wire(message.get("argument")))
                    reply = {"type": "reply", "ok": True, "value": as_sent(value)}
                except Exception as error:  # the game is over at the first broken rule
                    self._stop(str(error))
                self._send(reply)
            elif message.get("type") == "done":
                if not message.get("ok"):
                    self._stop(str(message.get("message", "Your program failed.")))
                try:
                    return game.finish(from_wire(message.get("result")))
                except Exception as error:
                    self._stop(str(error))
            else:
                self._stop(INVALID_MESSAGE)

    def close(self):
        if self.process.poll() is None:
            self.process.kill()
        self.process.wait()
        self.reader.join(timeout=5)
        for stream in (self.process.stdin, self.process.stdout):
            try:
                stream.close()
            except OSError:
                pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def play(source, exercise=None, game=None, time_limit=TIME_LIMIT):
    """Play one fresh game (or the given game) in its own process and return its result."""
    lab = _lab()
    game = game if game is not None else lab.create_game(exercise or lab.EXERCISES[0])
    with Runner(source, time_limit=time_limit) as runner:
        return runner.play(game)


def wilson(wins, trials):
    """The 95% Wilson interval for the true success rate, as on the page."""
    z = 1.959963984540054
    rate = wins / trials
    scale = 1 + z * z / trials
    center = (rate + z * z / (2 * trials)) / scale
    radius = z * math.sqrt(rate * (1 - rate) / trials + z * z / (4 * trials * trials)) / scale
    return max(0.0, center - radius), min(1.0, center + radius)


def main(argv=None):
    lab = _lab()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("program", type=Path, help="the Python file with your build_input()")
    parser.add_argument("--exercise", choices=lab.EXERCISES, default=lab.EXERCISES[0], help="which game to play")
    parser.add_argument("--trials", type=int, default=10, help="how many fresh games to play (default 10)")
    args = parser.parse_args(argv)
    if not 1 <= args.trials <= MAX_TRIALS:
        parser.error(f"--trials must be from 1 to {MAX_TRIALS}")

    source = args.program.read_text(encoding="utf-8")
    wins = 0
    number = 1
    try:
        with Runner(source, filename=args.program) as runner:
            for number in range(1, args.trials + 1):
                result = runner.play(lab.create_game(args.exercise))
                wins += bool(result.won)
                if args.trials <= 20:
                    print(f"game {number}: {'WIN ' if result.won else 'loss'}  {result.title} ({result.detail})")
    except GameStopped as error:
        print(f"game {number}: error: {error}")
        print(f"The run stopped after {number - 1} completed games ({wins} wins).")
        print("As on the page, an error ends the whole run and gives no success rate. Fix the program and run again.")
        return 1
    low, high = wilson(wins, args.trials)
    print(f"{args.exercise}: {wins}/{args.trials} wins, success rate {wins / args.trials:.2f}, 95% interval {low:.2f} to {high:.2f}")
    return 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--child"]:
        child_main()
    else:
        sys.exit(main())
