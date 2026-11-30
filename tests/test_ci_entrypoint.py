"""Check CI test commands without running frontend or browser tests."""

import contextlib
import io
import runpy
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent


class CiEntrypointTests(unittest.TestCase):
    def run_script(self, *arguments, status=0):
        stdout = io.StringIO()
        stderr = io.StringIO()

        def call(command):
            if command[0] == "yarn":
                print(*command[1:], sep="\n")
                return status
            return 0

        with patch.object(sys, "argv", ["runtests", *arguments]):
            with patch("subprocess.call", side_effect=call):
                with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(
                    stderr
                ):
                    with self.assertRaises(SystemExit) as result:
                        runpy.run_path(str(ROOT / "runtests"), run_name="__main__")
        return SimpleNamespace(
            returncode=result.exception.code,
            stdout=stdout.getvalue(),
            stderr=stderr.getvalue(),
        )

    def test_ci_modes(self):
        for argument, command in (
            ("--coverage", "coverage"),
            ("--es5", "test-es5"),
            ("--browser", "browser-test"),
        ):
            with self.subTest(argument=argument):
                result = self.run_script(argument)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout.splitlines(), [command])

    def test_rejects_unsupported_arguments(self):
        for argument in (
            "--config=other",
            "--setupFiles=other.js",
            "../test.js",
            "client/test.js;id",
        ):
            with self.subTest(argument=argument):
                result = self.run_script(argument)
                self.assertEqual(result.returncode, 2)
                self.assertIn("unsupported", result.stderr.lower())
                self.assertEqual(result.stdout, "")

    def test_returns_runner_status(self):
        self.assertEqual(self.run_script("--coverage", status=17).returncode, 17)

    def test_default_mode_and_conflicting_arguments(self):
        self.assertEqual(self.run_script().stdout.splitlines(), ["test"])
        for arguments in (
            ("--coverage", "--es5"),
            ("--coverage", "client/utils/continuation.test.js"),
        ):
            with self.subTest(arguments=arguments):
                result = self.run_script(*arguments)
                self.assertEqual(result.returncode, 2)
                self.assertIn("unsupported", result.stderr.lower())
                self.assertEqual(result.stdout, "")

    def test_focused_unit_test_path(self):
        result = self.run_script("client/utils/continuation.test.js", "--runInBand")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            result.stdout.splitlines(),
            [
                "jest",
                "--runTestsByPath",
                "client/utils/continuation.test.js",
                "--runInBand",
            ],
        )

    def test_coverage_runs_extra_tests_after_jest(self):
        with patch.object(sys, "argv", ["runtests", "--coverage"]):
            with patch("subprocess.call", return_value=0) as call:
                with self.assertRaises(SystemExit) as result:
                    runpy.run_path(str(ROOT / "runtests"), run_name="__main__")
        self.assertEqual(result.exception.code, 0)
        self.assertEqual(
            [item.args[0] for item in call.call_args_list],
            [
                ["yarn", "coverage"],
                [
                    sys.executable,
                    "-m",
                    "unittest",
                    "discover",
                    "-s",
                    "tests",
                    "-p",
                    "test_ci_*.py",
                ],
            ],
        )

    def test_focused_ci_test_uses_entry_point(self):
        with patch.object(sys, "argv", ["runtests", "tests/test_ci_installer.py"]):
            with patch("subprocess.call", return_value=0) as call:
                with self.assertRaises(SystemExit) as result:
                    runpy.run_path(str(ROOT / "runtests"), run_name="__main__")
        self.assertEqual(result.exception.code, 0)
        call.assert_called_once_with(
            [
                sys.executable,
                "-m",
                "unittest",
                "discover",
                "-s",
                "tests",
                "-p",
                "test_ci_installer.py",
            ]
        )

    def test_extra_test_failure_is_reported(self):
        with patch.object(sys, "argv", ["runtests"]):
            with patch("subprocess.call", side_effect=[0, 1]):
                with self.assertRaises(SystemExit) as result:
                    runpy.run_path(str(ROOT / "runtests"), run_name="__main__")
        self.assertEqual(result.exception.code, 1)
