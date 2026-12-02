import json
from pathlib import Path

import os
os.environ["OLLAMA_HOST"] = "http://127.0.0.1:11434"

from dotenv import load_dotenv
from ollama import generate, Client as cl
from postgrest import APIError
from supabase import Client, create_client

client = cl(host='http://127.0.0.1:11434')

load_dotenv()

supabase: Client = create_client(
    os.environ["SUPABASE_URL"],
    os.environ["SUPABASE_SECRET_KEY"],
)

QUEUE_FILE = Path(__file__).with_name("title_review_queue.jsonl")
START_AT_ARTICLE = 3090


def fetch_all(table_name):
    rows = []
    page_size = 1000
    start = 0

    while True:
        response = (
            supabase.table(table_name)
            .select("*")
            .range(start, start + page_size - 1)
            .execute()
        )
        batch = response.data or []
        rows.extend(batch)
        if len(batch) < page_size:
            return rows
        start += page_size


def queued_event_ids():
    if not QUEUE_FILE.exists():
        return set()
    with QUEUE_FILE.open(encoding="utf-8") as queue:
        return {json.loads(line)["event_id"] for line in queue if line.strip()}


def index():
    try:
        game_events = fetch_all("game_events")
        event_answers = fetch_all("event_answers")
    except APIError as error:
        print(f"Could not load database rows: {error.message}")
        return

    answers = {answer["event_id"]: answer["location_name"] for answer in event_answers}
    existing_ids = queued_event_ids()
    added = 0

    with QUEUE_FILE.open("a", encoding="utf-8") as queue:
        for article_number, event in enumerate(game_events, start=1):
            if article_number < START_AT_ARTICLE:
                continue
            if event["id"] in existing_ids:
                continue

            location = answers.get(event["id"])
            if not location or not event.get("headline"):
                print(f"Article #{article_number}: missing location or headline; skipped.")
                continue
            print(f"Reviewing article #{article_number} with AI...")
            percent_done = (article_number / len(game_events))
            num_equals = int(percent_done * (50))
            percent_visual = '[' +  ('=' * num_equals) + ('-' * (50 - num_equals)) + ']'
            print(f"{percent_visual}{percent_done*100:.1f}%")
            if(event['headline'] == "News Event"):
                response = generate(model="qwen3:8b", prompt=f"""
                                            Generate a headline for a location-guessing game. Keep its main event and meaning while removing details that reveal the target location.
                                            
                                            Target location: {location}
                                            Summary: <summary>{event['summary']}</summary>
                                            
                                            Instructions:
                                            - Do not write the target location anywhere.
                                            - Preserve the original facts. Do not add facts, speculate, or change what happened.
                                            - Keep the result concise and readable. Less than 15 tokens.
                                            - Return only the headline, with no label, quotation marks, or explanation.
                                            """).response.strip()
                print(f"Article #{article_number}: headline was generic; replaced with AI-generated headline.")
                item = {
                    "event_id": event["id"],
                    "location": location,
                    "original_headline": event["headline"],
                    "proposed_headline": response,
                    "summary": event["summary"],
                    "status": "pending",
                }
            #else:
            #    response = generate(model="qwen3:8b", prompt=f"""
            #                           You adjust headlines for a location-guessing game.
            #                           
            #                           Target location: {location}
            #                           Headline to review: <headline>{event['headline']}</headline>
            #                           
            #                           If the headline names the target location, uses a recognizable alias for it,
            #                           or names a smaller place within it that gives away the target, you will replace that section with the exact token [REDACTED].
            #                           
            #                           If uncertain, return the exact token pass
            #
            #                           If no mention of the target location is present, return the exact toekn pass
            #                           
            #                           Rules:
            #                           - You will not alter any part of the headline that doesn't need to be replaced with [REDACTED].
            #                           - Your response will be only the headline with possibly some [REDACTED] tokens or with the token pass. Do not add any explanation, quotation marks, or labels.
            #                           """).response.strip()
            #    if response == "pass":
            #        print(f"Article #{article_number}: headline is fine; skipped.")
            #        continue
            #    item = {
            #        "event_id": event["id"],
            #        "location": location,
            #        "original_headline": event["headline"],
            #        "proposed_headline": response,
            #        "summary": event["summary"],
            #        "status": "pending",
            #    }
                queue.write(json.dumps(item, ensure_ascii=False) + "\n")
                queue.flush()
                existing_ids.add(event["id"])
                added += 1
                print(f"Flagged article #{article_number}; suggestion saved.")

    print(f"Done. Added {added} flagged article(s) to {QUEUE_FILE.name}.")


if __name__ == "__main__":
    index()
