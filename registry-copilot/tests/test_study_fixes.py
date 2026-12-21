"""The fixes from the Copilot study of December 2026, in every mode.

Answers are Markdown lists sent as a list of lines, a blank reply means a busy provider, the
stricter machine learning check is for large models only, and passages fill the room best first.
"""

import json

from copilot import (
    mode_large,
    mode_short_context,
    parse,
    prompts,
    prompts_large,
    prompts_short_context,
    run,
)
from copilot.fields import NULL_TEXT, PATHS
from copilot.retrieve import Index

from .conftest import of
from .fake_provider import GATE, good_answers, openai_reply, section_of
from .test_mode_short_context import AI4EOSC, FIELD, FIELD_PATH, playing
from .test_retrieve import paper

LINES = ["- **Split Counts**:", "  - **Training set**: 3000", "  - **Test set**: 1321"]
STRICT = "The answer is false for a review"


def test_a_list_of_lines_is_one_markdown_value():
    item = {"value": LINES, "quote": "into 3000 training", "page": 1, "document": 0}
    answer = parse.answer("dataset/splits", item)
    assert answer.value == "\n".join(LINES)


def test_a_list_that_says_nothing_is_the_null_text():
    item = {"value": [NULL_TEXT], "quote": "", "page": 0, "document": 0}
    assert parse.answer("dataset/splits", item).value == NULL_TEXT


def test_every_mode_asks_for_markdown_lists():
    system = prompts.system_prompt()
    assert '"- **Label**: content"' in system
    assert "Do not copy the Format text" in system
    assert "No other Markdown" not in system
    # Null text goes on the empty items alone, and nested labels are names, never "Entry".
    assert "When only some items" in system
    assert "Entry" not in prompts.SAMPLE
    for schema in (
        prompts.section_schema("dataset"),
        prompts_large.draft_all_schema(),
        prompts_short_context.field_schema("dataset/splits"),
    ):
        assert json.dumps(prompts.LINES) in json.dumps(schema)
    assert prompts.SAMPLE in prompts_large.draft_all_task()
    assert prompts.SAMPLE in prompts_short_context.field_task("dataset/splits", "")


def test_the_strict_check_is_for_large_models_only():
    assert STRICT in prompts.gate_task(True)
    assert STRICT not in prompts.gate_task()
    assert STRICT in prompts_large.gate_task(True)
    assert run.Run.STRICT_GATE is False
    assert mode_large.Run2.STRICT_GATE is True
    assert mode_short_context.Run3.STRICT_GATE is False
    assert STRICT not in prompts_short_context.card_task(False)


def test_the_large_model_mode_asks_with_the_strict_check(service2, fake):
    service2.run()
    first = json.dumps(fake.requests[0]["body"])
    assert STRICT in first


def test_the_small_model_mode_asks_with_the_usual_check(service, fake):
    service.run()
    assert all(STRICT not in json.dumps(r["body"]) for r in fake.requests)


def test_a_blank_reply_is_asked_again_after_a_wait(service, fake):
    blanks = {"dataset": 2}

    def script(entry, _):
        task = fake.task(entry)
        section = section_of(task)
        if blanks.get(section):
            blanks[section] -= 1
            return 200, {}, openai_reply("")
        return None

    fake.script = script
    events = service.run()
    assert of(events, "error") == []
    assert events[-1]["type"] == "done"
    assert answer_of(events, "dataset/splits")


def test_a_blank_gate_reply_is_never_read_as_no(service, fake):
    left = [1]

    def script(entry, _):
        if section_of(fake.task(entry)) is None and left[0]:
            left[0] -= 1
            return 200, {}, openai_reply("")
        return None

    fake.script = script
    events = service.run()
    assert of(events, "gate")[0]["isMachineLearning"] is True
    assert events[-1]["type"] == "done"


def test_a_model_that_stays_blank_costs_one_section_in_the_small_model_mode(service, fake):
    def script(entry, _):
        if section_of(fake.task(entry)) == "model":
            return 200, {}, openai_reply("")
        return None

    fake.script = script
    events = service.run()
    errors = of(events, "error")
    assert [(e["fatal"], "Model section" in e["message"]) for e in errors] == [(False, True)]
    assert events[-1]["type"] == "done"
    assert answer_of(events, "dataset/splits")
    # The first ask and one after each wait.
    asked = [r for r in fake.requests if section_of(fake.task(r)) == "model"]
    assert len(asked) == 1 + len(run.BUSY_WAITS)


def test_a_down_section_leaves_the_others_in_the_small_model_mode(service, fake):
    def script(entry, _):
        if section_of(fake.task(entry)) == "evaluation":
            return 503, {}, b"{}"
        return None

    fake.script = script
    events = service.run()
    assert events[-1]["type"] == "done"
    assert answer_of(events, "dataset/splits")
    assert any(not e["fatal"] for e in of(events, "error"))


TOO_LONG = b'{"error": {"message": "This model\'s maximum context length is 8192 tokens."}}'


def test_a_retry_that_no_longer_fits_costs_one_section_in_the_small_model_mode(service, fake):
    # The line that asks again took a paper that only just fitted past the limit of the model.
    def script(entry, _):
        task = fake.task(entry)
        if section_of(task) != "model":
            return None
        if prompts.RETRY_LINE.strip() in task:
            return 400, {}, TOO_LONG
        return 200, {}, openai_reply("not json")

    fake.script = script
    events = service.run()
    errors = of(events, "error")
    assert [(e["fatal"], "Model section" in e["message"]) for e in errors] == [(False, True)]
    assert events[-1]["type"] == "done"
    assert answer_of(events, "dataset/splits")


def test_a_paper_too_long_at_the_first_ask_still_ends_the_run(service, fake):
    def script(entry, _):
        if section_of(fake.task(entry)) == "model":
            return 400, {}, TOO_LONG
        return None

    fake.script = script
    events = service.run()
    assert events[-1]["type"] == "error"
    assert events[-1]["code"] == "too_long"
    assert events[-1]["fatal"] is True


def test_the_short_context_mode_reads_a_list_of_lines(service, fake):
    playing(fake)
    play = fake.script

    def script(entry, number):
        chat = entry["path"].endswith("/completions")
        if chat and '### Field "dataset/splits"' in fake.task(entry):
            given = {"value": LINES, "quote": "into 3000 training", "page": 1, "document": 0}
            return 200, {}, openai_reply(json.dumps({"answers": {"dataset/splits": given}}))
        return play(entry, number)

    fake.script = script
    events = service.run(**AI4EOSC)
    assert answer_of(events, "dataset/splits") == "\n".join(LINES)


def test_a_blank_field_in_the_short_context_mode_is_asked_again(service, fake):
    playing(fake)
    play = fake.script
    left = [2]

    def script(entry, number):
        chat = entry["path"].endswith("/completions")
        if chat and '### Field "dataset/splits"' in fake.task(entry) and left[0]:
            left[0] -= 1
            return 200, {}, openai_reply("")
        return play(entry, number)

    fake.script = script
    events = service.run(**AI4EOSC)
    assert of(events, "error") == []
    assert events[-1] == {"type": "done", "answers": len(PATHS)}


def test_a_blank_card_is_asked_again(service, fake):
    playing(fake)
    play = fake.script
    left = [1]

    def script(entry, number):
        chat = entry["path"].endswith("/completions")
        if chat and FIELD not in fake.task(entry) and left[0]:
            left[0] -= 1
            return 200, {}, openai_reply("")
        return play(entry, number)

    fake.script = script
    events = service.run(**AI4EOSC)
    assert of(events, "gate")[0]["isMachineLearning"] is True
    assert events[-1]["type"] == "done"


def test_passages_fill_the_room_best_first():
    index = Index([paper()], numbered=True)
    query = "zircon benchmark held out marbles"
    small = index.search_fill(query, None, 9_000)
    large = index.search_fill(query, None, 20_000)
    assert len(index.render(small)) <= 9_000
    assert len(index.render(large)) <= 20_000
    assert "zircon" in index.render(small)
    assert len(large) >= len(small)
    assert len(index.search_fill(query, None, 200_000, most=3)) <= 3
    # When no passage fits, the best one is still read, cut to the room.
    assert index.search_fill(query, None, 100)


def test_every_field_has_its_words():
    assert set(prompts_short_context.FIELD_WORDS) == set(PATHS)


def answer_of(events, path):
    return next((e["value"] for e in of(events, "answer") if e["path"] == path), None)


def test_helpers_still_match():
    # The stand-in must answer each section, so these tests mean what they say.
    assert "dataset/splits" in good_answers("dataset")["answers"]
    assert GATE["isMachineLearning"] is True
    assert FIELD_PATH.search('### Field "dataset/splits"')[1] == "dataset/splits"
