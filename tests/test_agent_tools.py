import os

import pytest

from glassai.agent import tools
from glassai.agent.tools import ToolContext


@pytest.fixture()
def ctx(tmp_path):
    return ToolContext(timeout=10)


def test_write_read_roundtrip(tmp_path, ctx):
    target = tmp_path / "sub" / "note.txt"
    result = tools.write_file({"path": str(target), "content": "merhaba"}, ctx)
    assert result.startswith("Yazıldı")
    read = tools.read_file({"path": str(target)}, ctx)
    assert read == "merhaba"


def test_write_file_append(tmp_path, ctx):
    target = tmp_path / "note.txt"
    tools.write_file({"path": str(target), "content": "a"}, ctx)
    tools.write_file({"path": str(target), "content": "b", "append": True}, ctx)
    assert target.read_text("utf-8") == "ab"


def test_read_missing_file(ctx, tmp_path):
    assert "Dosya yok" in tools.read_file({"path": str(tmp_path / "nope")}, ctx)


def test_list_directory_sorts_dirs_first(tmp_path, ctx):
    (tmp_path / "b.txt").write_text("x", "utf-8")
    (tmp_path / "adir").mkdir()
    output = tools.list_directory({"path": str(tmp_path)}, ctx)
    lines = output.splitlines()[1:]
    assert lines[0].startswith("d")
    assert "adir" in lines[0]
    assert "b.txt" in lines[1]


def test_delete_path_refuses_root_and_home(ctx, tmp_path):
    assert "Güvenlik" in tools.delete_path({"path": "/"}, ctx)
    home = os.path.expanduser("~")
    assert "Güvenlik" in tools.delete_path({"path": home}, ctx)


def test_delete_path_requires_recursive_for_dirs(tmp_path, ctx):
    folder = tmp_path / "folder"
    folder.mkdir()
    (folder / "x").write_text("x", "utf-8")
    assert "recursive" in tools.delete_path({"path": str(folder)}, ctx)
    assert "Silindi" in tools.delete_path({"path": str(folder), "recursive": True}, ctx)
    assert not folder.exists()


def test_run_command_formats_output(monkeypatch, ctx):
    def fake(argv, timeout=60, cwd=None, shell=False, env=None):
        assert argv == ["/bin/sh", "-c", "echo merhaba"]
        return 0, "merhaba\n", ""

    monkeypatch.setattr(tools, "run_process", fake)
    output = tools.run_command({"command": "echo merhaba"}, ctx)
    assert "[çıkış kodu 0]" in output
    assert "merhaba" in output


def test_run_command_reports_stderr(monkeypatch, ctx):
    monkeypatch.setattr(tools, "run_process", lambda *a, **k: (2, "", "hata"))
    output = tools.run_command({"command": "false"}, ctx)
    assert "[stderr]" in output and "hata" in output


def test_run_command_rejects_missing_cwd(ctx):
    assert "Çalışma dizini yok" in tools.run_command(
        {"command": "ls", "cwd": "/definitely/missing/xyz"}, ctx
    )


def test_screenshot_without_backends(tmp_path, monkeypatch, ctx):
    monkeypatch.setattr(tools, "SCREENSHOT_DIR", str(tmp_path))
    monkeypatch.setattr(tools, "_have", lambda name: False)
    output = tools.screenshot({}, ctx)
    assert "alınamadı" in output
    assert "grim" in output


def test_ocr_requires_existing_file(ctx):
    assert "Görüntü yok" in tools.ocr_image({"path": "/nope.png"}, ctx)


def test_ocr_missing_binary(tmp_path, monkeypatch, ctx):
    image = tmp_path / "a.png"
    image.write_bytes(b"png")
    monkeypatch.setattr(tools, "_have", lambda name: False)
    assert "tesseract" in tools.ocr_image({"path": str(image)}, ctx)


def test_typing_without_backend(monkeypatch, ctx):
    monkeypatch.setattr(tools, "_input_backend", lambda: None)
    assert "Sanal klavye yok" in tools.type_text({"text": "x"}, ctx)
    assert "Sanal klavye yok" in tools.key_press({"keys": "Return"}, ctx)
    assert "Fare kontrolü yok" in tools.mouse_click({}, ctx)


def test_typing_uses_xdotool(monkeypatch, ctx):
    calls = []

    def fake(argv, **kwargs):
        calls.append(argv)
        return 0, "", ""

    monkeypatch.setattr(tools, "_input_backend", lambda: ("xdotool", ""))
    monkeypatch.setattr(tools, "run_process", fake)
    assert "karakter yazıldı" in tools.type_text({"text": "selam"}, ctx)
    assert calls[0][:2] == ["xdotool", "type"]


def test_human_size():
    assert tools._human(512) == "512 B"
    assert tools._human(2048) == "2.0 KB"
    assert tools._human(5 * 1024 * 1024) == "5.0 MB"


def test_trim_marks_cut_text():
    text = tools._trim("a" * 50, limit=10)
    assert text.startswith("a" * 10)
    assert "kırpıldı" in text


def test_screen_state_joins_parts(monkeypatch, ctx):
    monkeypatch.setattr(tools, "list_windows", lambda args, context: "pencere")
    monkeypatch.setattr(
        tools, "screenshot", lambda args, context: "Ekran görüntüsü: /tmp/a.png (1 KB)"
    )
    monkeypatch.setattr(tools, "ocr_image", lambda args, context: "ekran metni")
    output = tools.screen_state({}, ctx)
    assert "pencere" in output and "ekran metni" in output


def test_service_action_validation(ctx, monkeypatch):
    monkeypatch.setattr(tools, "_have", lambda name: True)
    assert "Geçersiz" in tools.service_control({"unit": "ssh", "action": "zap"}, ctx)
    assert "Birim adı" in tools.service_control({"action": "start"}, ctx)


def test_power_action_needs_valid_action(ctx):
    assert "Eylem" in tools.power_action({"action": "explode"}, ctx)
