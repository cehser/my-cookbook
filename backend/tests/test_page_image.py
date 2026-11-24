"""Bild einer Rezeptseite (``page_image``, W.65): Rangfolge JSON-LD > og:image > KI-Link,
tolerantes Lesen, Prüfung des KI-Links gegen das HTML. Ohne Netz."""

import json
from pathlib import Path

import pytest

from app.services.page_image import choose_image, link_in_html, page_image

FIXTURES = Path(__file__).parent / "fixtures"
CHEFKOCH_URL = (
    "https://www.chefkoch.de/rezepte/4338851730109694/Lemon-Tree-Zitronenpasta-mit-Haehnchen.html"
)
CHEFKOCH_IMAGE = (
    "https://img.chefkoch-cdn.de/rezepte/4338851730109694/bilder/1573289/crop-960x540/"
    "lemon-tree-zitronenpasta-mit-haehnchen.jpg"
)
PAGE = "https://rezepte.example/suppen/linsen"


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def _page(*jsonld: object, head: str = "", body: str = "") -> str:
    scripts = "".join(
        f'<script type="application/ld+json">{b if isinstance(b, str) else json.dumps(b)}</script>'
        for b in jsonld
    )
    return f"<html><head>{head}{scripts}</head><body>{body}</body></html>"


OG = '<meta property="og:image" content="https://bilder.example/og.jpg">'


def test_chefkoch_jsonld_with_id_reference() -> None:
    # Recipe.image ist nur {"@id": …#primaryimage}, die URL steht am ImageObject im @graph
    assert page_image(_fixture("chefkoch_lemon_tree.html"), CHEFKOCH_URL) == (
        CHEFKOCH_IMAGE,
        "jsonld",
    )


def test_og_only_relative_and_head_only() -> None:
    # og:image vor twitter:image, relativ aufgelöst, Entität entschlüsselt; Meta im body zählt nicht
    assert page_image(_fixture("og_only.html"), PAGE) == (
        "https://rezepte.example/media/linsensuppe.jpg?w=1200&h=800",
        "og",
    )


def test_twitter_image_when_no_og() -> None:
    head = '<meta name="twitter:image" content="https://bilder.example/tw.jpg">'
    assert page_image(_page(head=head), PAGE) == ("https://bilder.example/tw.jpg", "og")


def test_jsonld_beats_og() -> None:
    html = _page({"@type": "Recipe", "image": "https://bilder.example/ld.jpg"}, head=OG)
    assert page_image(html, PAGE) == ("https://bilder.example/ld.jpg", "jsonld")


@pytest.mark.parametrize(
    "image",
    [
        {"@type": "ImageObject", "url": "https://bilder.example/ld.jpg"},
        ["https://bilder.example/ld.jpg", "https://bilder.example/zwei.jpg"],
        [{"url": "https://bilder.example/ld.jpg"}, {"url": "https://bilder.example/zwei.jpg"}],
    ],
    ids=["objekt", "liste", "liste-objekte"],
)
def test_jsonld_graph_image_forms(image: object) -> None:
    doc = {
        "@context": "https://schema.org",
        "@graph": [{"@type": "WebPage"}, {"@type": ["Recipe", "NewsArticle"], "image": image}],
    }
    assert page_image(_page(doc), PAGE) == ("https://bilder.example/ld.jpg", "jsonld")


def test_jsonld_top_level_list_and_relative() -> None:
    doc = [{"@type": "BreadcrumbList"}, {"@type": "schema:Recipe", "image": "/img/r.jpg"}]
    assert page_image(_page(doc), PAGE) == ("https://rezepte.example/img/r.jpg", "jsonld")


def test_several_recipes_no_jsonld_image() -> None:
    html = _page(
        {"@type": "Recipe", "image": "https://bilder.example/a.jpg"},
        {"@type": "Recipe", "image": "https://bilder.example/b.jpg"},
        head=OG,
    )
    assert page_image(html, PAGE) == ("https://bilder.example/og.jpg", "og")


def test_broken_block_skipped() -> None:
    html = _page("{kaputt", {"@type": "Recipe", "image": "https://bilder.example/ld.jpg"})
    assert page_image(html, PAGE) == ("https://bilder.example/ld.jpg", "jsonld")


@pytest.mark.parametrize(
    "image", ["javascript:alert(1)", "data:image/png;base64,AAAA", "", None, 42, {"@id": "#fehlt"}]
)
def test_unusable_jsonld_image_falls_back_to_og(image: object) -> None:
    html = _page({"@type": "Recipe", "image": image}, head=OG)
    assert page_image(html, PAGE) == ("https://bilder.example/og.jpg", "og")


def test_nothing_found() -> None:
    assert page_image("<html><body>Bitte warten …</body></html>", PAGE) is None
    assert page_image("", PAGE) is None
    assert page_image("<<<\x00 kein html", PAGE) is None


# --- KI-Link ---------------------------------------------------------------


AI_LINK = "https://bilder.example/r.jpg?w=640&h=427"


def test_link_in_html_with_entities_and_json_escapes() -> None:
    assert link_in_html(AI_LINK, '<img src="https://bilder.example/r.jpg?w=640&amp;h=427">')
    assert link_in_html(AI_LINK, '{"image":"https:\\/\\/bilder.example\\/r.jpg?w=640&h=427"}')
    assert not link_in_html(AI_LINK, '<img src="https://bilder.example/r.jpg?w=960">')


def test_choose_page_image_beats_ai() -> None:
    html = _page(head=OG, body=f'<img src="{AI_LINK}">')
    assert choose_image(AI_LINK, html, PAGE) == ("https://bilder.example/og.jpg", "og")


def test_choose_ai_link_in_html() -> None:
    html = _page(body='<img src="https://bilder.example/r.jpg?w=640&amp;h=427">')
    assert choose_image(AI_LINK, html, PAGE) == (AI_LINK, "ai")


def test_choose_ai_link_not_in_html_dropped() -> None:
    assert choose_image(AI_LINK, _page(body="<p>Rezept</p>"), PAGE) == (None, None)


def test_choose_without_html_takes_ai_link() -> None:
    assert choose_image(AI_LINK, None, PAGE) == (AI_LINK, "ai")
    assert choose_image(None, None, PAGE) == (None, None)


def test_choose_ai_link_resolved_and_http_only() -> None:
    # Geprüft wird der Link, wie die KI ihn liefert; zurück kommt er aufgelöst
    html = _page(body='<img src="/img/a.jpg">')
    assert choose_image("/img/a.jpg", html, PAGE) == ("https://rezepte.example/img/a.jpg", "ai")
    assert choose_image("/img/a.jpg", None, PAGE) == ("https://rezepte.example/img/a.jpg", "ai")
    for link in ("data:image/png;base64,AAAA", "javascript:alert(1)", "ftp://x.example/a.jpg"):
        assert choose_image(link, f'<img src="{link}">', PAGE) == (None, None), link
        assert choose_image(link, None, PAGE) == (None, None), link


# --- Feindliche Seiten (Nacharbeit 1) --------------------------------------


DEEP = "[" * 100_000


def test_deeply_nested_jsonld_skipped() -> None:
    # json wirft RecursionError (kein ValueError): Block überspringen, weiter mit og
    html = _page(DEEP, head=OG)
    assert page_image(html, PAGE) == ("https://bilder.example/og.jpg", "og")
    assert choose_image(None, _page(DEEP), PAGE) == (None, None)
    assert choose_image(AI_LINK, _page(DEEP), PAGE) == (None, None), "KI-Link steht nicht darin"


def test_nested_image_lists_only_one_level() -> None:
    # Verschachtelte Listen unter `image`: nur eine Ebene zählt, ohne Rekursion
    nested = "[" * 500 + '"https://bilder.example/t.jpg"' + "]" * 500
    block = '{"@type":"Recipe","image":' + nested + "}"
    assert page_image(_page(block, head=OG), PAGE) == ("https://bilder.example/og.jpg", "og")


def test_parser_failure_gives_no_image_not_ai_link(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.services import page_image as module

    def _boom(*_args, **_kwargs):
        raise RecursionError("zu tief")

    monkeypatch.setattr(module, "_jsonld_image", _boom)
    html = _page(head=OG, body=f'<img src="{AI_LINK}">')
    assert choose_image(AI_LINK, html, PAGE) == (None, None)


def test_id_reference_to_recipe_ignored() -> None:
    doc = {
        "@graph": [
            {"@type": "Recipe", "@id": "#r", "image": {"@id": "#r"}, "url": "https://x.example/r"}
        ]
    }
    assert page_image(_page(doc, head=OG), PAGE) == ("https://bilder.example/og.jpg", "og")
