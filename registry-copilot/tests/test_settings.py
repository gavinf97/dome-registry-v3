import pytest

from copilot import settings


@pytest.fixture
def folder(tmp_path, monkeypatch):
    (tmp_path / "copilot_shared_key").write_text("k" * 64 + "\n")
    (tmp_path / "deepseek_api_key").write_text("")
    monkeypatch.setenv("COPILOT_SECRETS_DIR", str(tmp_path))
    for name in (
        "COPILOT_BUILTINS",
        "COPILOT_PIPELINE",
        "COPILOT_MODE",
        "COPILOT_DEFAULT_MODEL",
        "COPILOT_DEFAULT_THINKING",
        "COPILOT_DEFAULT_BASE_URL",
    ):
        monkeypatch.delenv(name, raising=False)
    return tmp_path


def test_defaults(folder):
    s = settings.load()
    assert [b.id for b in s.builtins] == ["deepseek", "ai4eosc"]
    deepseek, ai4eosc = s.builtins
    assert deepseek.model == "deepseek-flash"
    assert deepseek.key is None
    assert deepseek.thinking is False
    assert deepseek.mode == "large"
    assert deepseek.free is False
    assert ai4eosc.model == "AI4EOSC/mistralai/Mistral-Small-3.1-24B-Instruct-2503"
    assert ai4eosc.embed_model == "AI4EOSC/Qwen/Qwen3-Embedding-4B"
    assert ai4eosc.mode == "short-context"
    assert ai4eosc.free is True
    assert s.mode == "small"
    assert "kkkk" not in repr(s)


def test_each_key_comes_from_its_own_file(folder):
    (folder / "deepseek_api_key").write_text("sk-deep-canary\n")
    (folder / "ai4eosc_api_key").write_text("ai4-canary\n")
    s = settings.load()
    assert s.builtin("deepseek").key == "sk-deep-canary"
    assert s.builtin("ai4eosc").key == "ai4-canary"
    assert "canary" not in repr(s)


def test_a_missing_ai4eosc_key_is_no_reason_to_stop(folder):
    assert settings.load().builtin("ai4eosc").key is None


def test_the_older_settings_still_set_deepseek(folder, monkeypatch):
    monkeypatch.setenv("COPILOT_DEFAULT_MODEL", "deepseek-other")
    monkeypatch.setenv("COPILOT_DEFAULT_THINKING", "enabled")
    monkeypatch.setenv("COPILOT_PIPELINE", "1")
    deepseek = settings.load().builtin("deepseek")
    assert (deepseek.model, deepseek.thinking, deepseek.mode) == ("deepseek-other", True, "small")
    monkeypatch.setenv("COPILOT_DEEPSEEK_MODEL", "deepseek-newer")
    monkeypatch.setenv("COPILOT_DEEPSEEK_PIPELINE", "2")
    deepseek = settings.load().builtin("deepseek")
    assert (deepseek.model, deepseek.mode) == ("deepseek-newer", "large")
    monkeypatch.setenv("COPILOT_DEEPSEEK_MODE", "small")
    assert settings.load().builtin("deepseek").mode == "small"


def test_a_mode_is_set_by_its_id_or_its_old_number(folder, monkeypatch):
    monkeypatch.setenv("COPILOT_MODE", "large")
    assert settings.load().mode == "large"
    monkeypatch.setenv("COPILOT_MODE", "1")
    assert settings.load().mode == "small"
    monkeypatch.setenv("COPILOT_AI4EOSC_MODE", "Small")
    assert settings.load().builtin("ai4eosc").mode == "small"


def test_each_model_has_its_own_settings(folder, monkeypatch):
    monkeypatch.setenv("COPILOT_BUILTINS", "ai4eosc")
    monkeypatch.setenv("COPILOT_AI4EOSC_MODEL", "AI4EOSC/default")
    monkeypatch.setenv("COPILOT_AI4EOSC_EMBED_MODEL", "AI4EOSC/default-embeddings")
    monkeypatch.setenv("COPILOT_AI4EOSC_PIPELINE", "2")
    s = settings.load()
    assert [b.id for b in s.builtins] == ["ai4eosc"]
    assert s.builtin("deepseek") is None
    only = s.builtins[0]
    assert (only.model, only.embed_model, only.mode) == (
        "AI4EOSC/default",
        "AI4EOSC/default-embeddings",
        "large",
    )


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("COPILOT_DEFAULT_BASE_URL", "https://evil.example.org"),
        ("COPILOT_DEFAULT_BASE_URL", "http://api.deepseek.com"),
        ("COPILOT_DEFAULT_BASE_URL", "https://vllm.cloud.ai4eosc.eu/v1"),
        ("COPILOT_DEFAULT_MODEL", "a b"),
        ("COPILOT_DEFAULT_THINKING", "maybe"),
        ("COPILOT_BUILTINS", "deepseek,evil"),
        ("COPILOT_BUILTINS", "deepseek,deepseek"),
        ("COPILOT_BUILTINS", ",,"),
        ("COPILOT_DEEPSEEK_PIPELINE", "3"),
        ("COPILOT_AI4EOSC_PIPELINE", "9"),
        ("COPILOT_AI4EOSC_MODEL", "a//b"),
        ("COPILOT_AI4EOSC_EMBED_MODEL", "x y"),
        ("COPILOT_PIPELINE", "3"),
        ("COPILOT_MODE", "short-context"),
        ("COPILOT_DEEPSEEK_MODE", "medium"),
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
