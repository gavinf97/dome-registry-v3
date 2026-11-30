import time

import pytest

from copilot.textutil import QuoteFinder, clean, fold, strip_emails


@pytest.mark.parametrize(
    "text",
    [
        "write to ada@example.org today",
        "ada.example+x@mail.example.org",
        "{ada, bo.sample}@example.org",
        "ada @ example.org",
        "ada [at] example [dot] org",
        "ada(at)example.org",
        "ada@localhost",
        "ada@example-\nfoo",
        "mailto:ada@example.org",
    ],
)
def test_emails_are_removed(text):
    out = strip_emails(text)
    assert "@" not in out
    assert "ada" not in out
    assert "[email removed]" in out


@pytest.mark.parametrize("text", ["mAP of 0.5 at 10 epochs", "look at example 3.", "v1.2 at run.5"])
def test_other_text_is_kept(text):
    assert strip_emails(text) == text


def test_email_removal_is_fast_on_hostile_text():
    start = time.monotonic()
    for text in ("a" * 300_000, "a." * 150_000, "{" * 100_000, "a@" * 100_000, "a at " * 60_000):
        strip_emails(text)
    assert time.monotonic() - start < 10


@pytest.mark.parametrize(
    ("quote", "page"),
    [
        (
            "an efficient classification model was fitted",
            "an e\ufb03cient classi\ufb01cation model\nwas fitted",
        ),
        ("no marble shared between sets", "no marble shared be-\ntween sets"),
        ("no marble shared between sets", "no marble shared be\ufffetween sets"),
        ("the 'best' \"model\" of all", "the \u2018best\u2019 \u201cmodel\u201d of all"),
        ("values from 10-20 units here", "values from 10\u201320 units   here"),
        ("soft hyphenation is ignored", "soft hy\u00adphen\u00adation is ignored"),
        ("H2O levels were read daily", "H\u2082O levels were read daily"),
    ],
)
def test_folding_matches_the_same_words(quote, page):
    assert QuoteFinder([[clean(page)]]).find(quote, 0, 1) == (0, 1)


@pytest.mark.parametrize(
    ("quote", "page"),
    [
        ("the score was -0.51 in all", "the score was 0.51 in all"),
        ("the score was 0.15 in all", "the score was 0.51 in all"),
        ("The method ... was good", "The method was very good"),
        ("short", "short"),
        ("", "anything at all here"),
        ("we used 12 trees in total", "we used 1-2 trees in total"),
    ],
)
def test_different_words_do_not_match(quote, page):
    assert QuoteFinder([[page]]).find(quote, 0, 1) is None


def test_page_and_document_are_corrected():
    finder = QuoteFinder(
        [["first page words", "the sentence that matters"], ["extra material text"]]
    )
    assert finder.find("the sentence that matters", 0, 1) == (0, 2)
    assert finder.find("the sentence that matters", 0, 99) == (0, 2)
    assert finder.find("the sentence that matters", 7, None) == (0, 2)
    assert finder.find("extra material text", 0, 1) == (1, 1)


def test_a_sentence_over_two_pages_is_found_on_the_first():
    finder = QuoteFinder([["it starts on this page and", "ends on the next page"]])
    assert finder.find("on this page and ends on the next", 0, 2) == (0, 1)


def test_a_repeated_quote_keeps_the_page_that_was_given():
    finder = QuoteFinder([["a sentence used twice", "a sentence used twice"]])
    assert finder.find("a sentence used twice", 0, 2) == (0, 2)


def test_clean_removes_control_characters():
    assert clean("a\x00b\r\nc\x07\ud800") == "ab\nc"
    assert fold("A  b\n") == "Ab"
