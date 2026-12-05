#!/usr/bin/env python3
"""Verify the QDF live storefront through CloudFront.

The anonymous checks are read-only. Supplying two dedicated Cognito test
accounts enables live checks that place one demo order. Credentials and
response bodies are kept out of verification output.
"""

import argparse
import json
import os
from pathlib import Path
import re
import stat
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID, uuid4


ORIGIN = "https://dlvuix2knnkqk.cloudfront.net"
CHAT = "/api/storefront/chat"
CONFIRM = "/api/storefront/confirm"
CHAT_MESSAGE = "Order two orange bike lights"
APP_HOST = urlsplit(ORIGIN).hostname
EXPECTED_PRODUCT = "Orange bike light"
COGNITO_HOST = "qdf-webapp-e6e0ab8b8cc958586deb2b32.auth.us-east-1.amazoncognito.com"


class VerificationError(Exception):
    """A check failed with a message safe to print."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def require(condition, message):
    if not condition:
        raise VerificationError(message)


def config_from_file(path):
    require(not path.is_symlink() and path.is_file(), "Credentials must be a regular file.")
    require(stat.S_IMODE(path.stat().st_mode) == 0o600, "Credentials file must have mode 0600.")
    try:
        config = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise VerificationError("Could not read the private credentials file.") from None
    require(isinstance(config, dict) and config.get("origin") == ORIGIN,
            "Credentials file origin must match the verified QDF deployment.")
    return validate_users(config.get("users"))


def validate_users(users):
    require(isinstance(users, list) and len(users) == 2, "Two synthetic test accounts are required.")
    for user in users:
        require(isinstance(user, dict), "Invalid synthetic account format.")
        address = user.get("email")
        require(isinstance(address, str) and bool(address.strip()), "Missing synthetic account email.")
        require(isinstance(user.get("password"), str) and user["password"], "Missing synthetic account password.")
    require(users[0]["email"].casefold() != users[1]["email"].casefold(), "Use two distinct test accounts.")
    return users


def users_from_environment():
    users = [
        {"email": os.getenv(f"E2E_USER_{label}_EMAIL"), "password": os.getenv(f"E2E_USER_{label}_PASSWORD")}
        for label in ("A", "B")
    ]
    return validate_users(users) if any(value for user in users for value in user.values()) else None


def public_request(path, body=None):
    headers = {"User-Agent": "QDF storefront verification"}
    if body is not None:
        headers.update({"Origin": ORIGIN, "Content-Type": "application/json"})
    request = Request(ORIGIN + path, headers=headers, data=body)
    try:
        result = build_opener(NoRedirect()).open(request, timeout=20)
    except HTTPError as error:
        result = error
    except (OSError, URLError):
        raise VerificationError("The live QDF CloudFront origin was unreachable.") from None
    with result:
        return result.status, result.headers, result.read(16_384)


def public_checks():
    status, _, text = public_request("/api/health")
    require(status == 200 and text.strip() == b"ok", f"Health endpoint returned unexpected HTTP {status}.")
    for path in ("/", "/storefront", "/tasks"):
        status, headers, _ = public_request(path)
        login_redirect = urlsplit(urljoin(ORIGIN, headers.get("Location", "")))
        require(status in (301, 302, 303, 307, 308) and
                login_redirect.scheme == "https" and login_redirect.hostname == APP_HOST and
                login_redirect.path == "/sign-in",
                f"Anonymous {path} did not redirect to sign-in (HTTP {status}).")
    for path, body in (
        (CHAT, json.dumps({"messages": [{"role": "user", "content": CHAT_MESSAGE}]}).encode()),
        (CONFIRM, json.dumps({"draftId": str(uuid4())}).encode()),
    ):
        status, _, _ = public_request(path, body)
        require(status == 401, f"Anonymous {path} returned HTTP {status}, expected 401.")
    print("PASS CloudFront health, protected page redirects, and anonymous API denial.")


def login(page, user):
    page.goto(ORIGIN + "/sign-in", wait_until="domcontentloaded")
    page.get_by_role("link", name="Sign in with Cognito", exact=True).click()
    username = page.locator('input[name="username"]:visible')
    password = page.locator('input[name="password"]:visible')
    username.wait_for()
    host = urlsplit(page.url)
    require(host.scheme == "https" and host.hostname == COGNITO_HOST,
            "Sign-in redirected to an unexpected Cognito host.")
    username.fill(user["email"])
    password.fill(user["password"])
    page.locator('form:has(input[name="password"]) button[type="submit"]:visible').click()
    page.wait_for_url(lambda url: urlsplit(url).hostname == APP_HOST, timeout=30_000)
    page.get_by_role("link", name="Quick & Dirty Fix", exact=True).wait_for(timeout=30_000)
    page.goto(ORIGIN + "/storefront", wait_until="domcontentloaded")
    require(urlsplit(page.url).path == "/storefront", "Synthetic Cognito session could not open the storefront.")


def safe_json(response, path):
    try:
        payload = response.json()
    except Exception:
        raise VerificationError(f"{path} returned unreadable JSON (HTTP {response.status}).") from None
    require(isinstance(payload, dict), f"{path} returned an invalid object (HTTP {response.status}).")
    return payload


def post(page, path, body):
    # Use the signed-in browser's network path and keep session headers out of
    # APIRequestContext errors, which can include a copy of the Cookie header.
    status, payload = page.evaluate(
        """async ({path, body}) => {
            const response = await fetch(path, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(body),
                redirect: 'manual',
                signal: AbortSignal.timeout(55000),
            });
            return [response.status, await response.json().catch(() => null)];
        }""",
        {"path": path, "body": body},
    )
    require(isinstance(payload, dict), f"{path} returned an invalid object (HTTP {status}).")
    return status, payload


def is_post(response, path):
    return response.request.method == "POST" and urlsplit(response.url).path == path


def order_id(payload, kind):
    order = payload.get(kind)
    require(isinstance(order, dict), f"The storefront response did not contain a valid {kind}.")
    try:
        identifier = str(UUID(order.get("id", "")))
    except (TypeError, ValueError, AttributeError):
        raise VerificationError(f"The storefront response did not contain a valid {kind} ID.") from None
    return order, identifier


def authenticated_checks(users, expected_starting_stock, executable):
    from playwright.sync_api import Error as BrowserError, sync_playwright

    stage = "start Chromium"
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=executable, headless=True)
            a = browser.new_context()
            b = browser.new_context()
            page_a = a.new_page()
            stage = "sign in both synthetic accounts"
            login(page_a, users[0])
            page_b = b.new_page()
            login(page_b, users[1])

            stage = "open the storefront homepage and create a draft in the browser"
            page_a.goto(ORIGIN + "/", wait_until="domcontentloaded")
            require(urlsplit(page_a.url).path == "/", "The storefront was not rendered at the homepage.")
            page_a.get_by_role("textbox", name="Message the storefront", exact=True).fill(CHAT_MESSAGE)
            with page_a.expect_response(lambda response: is_post(response, CHAT), timeout=55_000) as pending:
                page_a.get_by_role("button", name="Send", exact=True).click()
            response = pending.value
            require(response.status == 200, f"Chat draft returned HTTP {response.status}.")
            draft, draft_id = order_id(safe_json(response, CHAT), "draft")
            require(draft.get("quantity") == 2 and draft.get("product") == EXPECTED_PRODUCT and
                    draft.get("totalCents") == 4_800 and draft.get("currency") == "USD",
                    "Chat produced the wrong product, quantity, or quote.")
            approval = page_a.get_by_role("button", name="Confirm Order", exact=True)
            approval.wait_for()
            print("PASS Browser chat returned the expected draft and displayed explicit confirmation.")

            stage = "check cross-account draft isolation"
            forbidden, foreign = post(page_b, CONFIRM, {"draftId": draft_id})
            missing, absent = post(page_b, CONFIRM, {"draftId": str(uuid4())})
            require(forbidden == missing == 404 and foreign.get("error") == absent.get("error"),
                    "Another account can distinguish or access an owned order draft.")
            print("PASS Cross-account and missing draft confirmations are indistinguishable.")

            stage = "confirm the order in the browser"
            with page_a.expect_response(lambda response: is_post(response, CONFIRM), timeout=35_000) as pending:
                approval.click()
            response = pending.value
            require(response.status == 200, f"Order confirmation returned HTTP {response.status}.")
            committed, identifier = order_id(safe_json(response, CONFIRM), "order")
            left = committed.get("stockRemaining")
            require(committed.get("quantity") == 2 and committed.get("product") == EXPECTED_PRODUCT and
                    isinstance(left, int) and left >= 0,
                    "The committed order did not report the expected item and a valid stock count.")
            if expected_starting_stock is not None:
                require(left == expected_starting_stock - 2, "The committed stock count did not drop by two.")
            receipt = page_a.get_by_role("region", name="Order receipt")
            receipt.get_by_role("heading", name="Order saved", exact=True).wait_for()
            receipt.get_by_text(identifier, exact=True).wait_for()
            stock_label = receipt.locator("dt").filter(has_text=re.compile(r"^Stock after order$"))
            require(stock_label.locator("xpath=following-sibling::dd[1]").text_content() == str(left),
                    "The rendered receipt did not show the committed stock count.")
            print(f"PASS Browser confirmation returned order {identifier} and {left} remaining in stock.")

            stage = "replay the same confirmation"
            code, replay = post(page_a, CONFIRM, {"draftId": draft_id})
            duplicate, duplicate_id = order_id(replay, "order")
            require(code == 200 and duplicate_id == identifier and duplicate.get("stockRemaining") == left,
                    "Duplicate confirmation did not return the original order and stock count.")
            print("PASS Repeated confirmation returned the original order ID and stock count.")

            stage = "verify persisted order and cross-account lookup"
            for path in (f"/?order={identifier}", f"/storefront?order={identifier}"):
                page_a.goto(ORIGIN + path, wait_until="domcontentloaded")
                page_a.get_by_role("region", name="Order receipt").get_by_text(identifier, exact=True).wait_for()
            for path in (f"/?order={identifier}", f"/storefront?order={uuid4()}"):
                page_b.goto(ORIGIN + path, wait_until="domcontentloaded")
                page_b.get_by_text("Order could not be found.", exact=True).wait_for()
            print("PASS The owner can reload the order on both storefront URLs. Foreign and unknown lookups match.")

            stage = "test out-of-stock request"
            ask = {"messages": [{"role": "user",
                                "content": f"Draft an order for {left + 1} orange bike lights."}]}
            status, unavailable = post(page_a, CHAT, ask)
            require(status == 200 and unavailable.get("draft") is None and
                    isinstance(unavailable.get("answer"), str),
                    f"Out-of-stock request produced a draft or unexpected HTTP {status}.")
            print("PASS Requested quantity above available stock produced no order draft.")
            browser.close()
    except BrowserError:
        raise VerificationError(f"Browser verification failed at this stage: {stage}.") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--credentials-file", type=Path)
    parser.add_argument("--expected-starting-stock", type=int)
    parser.add_argument("--chromium-executable")
    options = parser.parse_args()
    try:
        public_checks()
        users = config_from_file(options.credentials_file) if options.credentials_file else users_from_environment()
        if users is None:
            print("SKIP authenticated storefront checks. Two dedicated Cognito test accounts are required.")
            return 0
        authenticated_checks(users, options.expected_starting_stock, options.chromium_executable)
    except (VerificationError, OSError, ImportError) as error:
        message = str(error) if isinstance(error, VerificationError) else type(error).__name__
        print(f"FAIL {message}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
