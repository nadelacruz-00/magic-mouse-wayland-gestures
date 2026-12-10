"""The installer owns only a marked block in /etc/libinput/local-overrides.quirks.

The shell functions run against a temporary file with `sudo` replaced by a stub
that runs the command directly, so nothing under /etc is touched.
"""
import re
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
BEGIN = "# BEGIN magic-mouse-wayland-gestures"
END = "# END magic-mouse-wayland-gestures"


def function_source(script: str, name: str) -> str:
    text = (REPO / script).read_text(encoding="utf-8")
    match = re.search(rf"^{name}\(\) \{{\n.*?^\}}\n", text, re.MULTILINE | re.DOTALL)
    assert match, f"{name} not found in {script}"
    return match.group(0)


def run(tmp_path: Path, calls: str) -> None:
    script = "\n".join([
        "set -Eeuo pipefail",
        "sudo() { \"$@\"; }",
        "command() { [[ $2 == libinput ]] && return 1; builtin command \"$@\"; }",
        f'PROJECT="magic-mouse-wayland-gestures"',
        f'SCRIPT_DIR="{REPO}"',
        f'QUIRKS_FILE="{tmp_path}/libinput/local-overrides.quirks"',
        f'QUIRKS_BEGIN="{BEGIN}"',
        f'QUIRKS_END="{END}"',
        "QUIRKS_TOUCHED=false; QUIRKS_EXISTED=false; PREVIOUS_QUIRKS=''",
        function_source("install.sh", "quirks_without_project_block"),
        function_source("install.sh", "install_quirks"),
        function_source("uninstall.sh", "remove_quirks"),
        calls,
    ])
    subprocess.run(["bash", "-c", script], check=True, timeout=30)


def quirks(tmp_path: Path) -> Path:
    return tmp_path / "libinput" / "local-overrides.quirks"


def test_install_creates_file_with_one_block(tmp_path: Path):
    run(tmp_path, "install_quirks")

    text = quirks(tmp_path).read_text()
    assert text.count(BEGIN) == 1 and text.count(END) == 1
    assert "ModelTabletModeNoSuspend=1" in text
    assert "MatchName=Magic Mouse Gesture Touchpad" in text


def test_install_is_idempotent_and_keeps_other_quirks(tmp_path: Path):
    quirks(tmp_path).parent.mkdir()
    other = "[My keyboard]\nMatchName=Other\nAttrKeyboardIntegration=internal\n"
    quirks(tmp_path).write_text(other)

    run(tmp_path, "install_quirks; install_quirks")

    text = quirks(tmp_path).read_text()
    assert text.startswith(other)
    assert text.count(BEGIN) == 1


def test_uninstall_removes_only_the_block(tmp_path: Path):
    quirks(tmp_path).parent.mkdir()
    other = "[My keyboard]\nMatchName=Other\nAttrKeyboardIntegration=internal\n"
    quirks(tmp_path).write_text(other)

    run(tmp_path, "install_quirks; remove_quirks")

    assert quirks(tmp_path).read_text() == other


def test_uninstall_deletes_file_left_empty(tmp_path: Path):
    run(tmp_path, "install_quirks; remove_quirks")

    assert not quirks(tmp_path).exists()
    assert not quirks(tmp_path).parent.exists()


def test_quirk_file_validates_with_libinput(tmp_path: Path):
    """libinput itself accepts the block (skipped when libinput-tools is absent)."""
    import shutil
    import pytest

    if not shutil.which("libinput"):
        pytest.skip("libinput tool not installed")
    data_dir = tmp_path / "quirks"
    data_dir.mkdir()
    (data_dir / "50-test.quirks").write_text(
        (REPO / "libinput" / "magic-mouse-wayland-gestures.quirks").read_text()
    )
    result = subprocess.run(
        ["libinput", "quirks", "validate", "--data-dir", str(data_dir)],
        capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0, result.stdout + result.stderr
