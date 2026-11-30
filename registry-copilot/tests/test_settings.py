import pytest

from copilot import settings


@pytest.fixture
def folder(tmp_path, monkeypatch):
    (tmp_path / "copilot_shared_key").write_text("k" * 64 + "\n")
    (tmp_path / "deepseek_api_key").write_text("")
    monkeypatch.setenv("COPILOT_SECRETS_DIR", str(tmp_path))
    return tmp_path


def test_defaults(folder):
    s = settings.load()
    assert s.default_model == "deepseek-flash"
    assert s.default_key is None
    assert s.default_thinking is False
    assert "kkkk" not in repr(s)


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("COPILOT_DEFAULT_BASE_URL", "https://evil.example.org"),
        ("COPILOT_DEFAULT_BASE_URL", "http://api.deepseek.com"),
        ("COPILOT_DEFAULT_MODEL", "a b"),
        ("COPILOT_DEFAULT_THINKING", "maybe"),
    ],
)
def test_bad_settings_stop_the_start(folder, monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(SystemExit) as caught:
        settings.load()
    assert value not in str(caught.value)


def test_a_short_shared_key_stops_the_start(folder):
    (folder / "copilot_shared_key").write_text("short")
    with pytest.raises(SystemExit):
        settings.load()
