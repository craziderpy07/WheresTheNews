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

QUEUE_FILE = Path(__file__).with_name("summary_review_queue.jsonl")
START_AT_ARTICLE = 3675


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
            if not location or not event.get("summary"):
                print(f"Article #{article_number}: missing location or summary; skipped.")
                continue

            print(f"Reviewing article #{article_number} with AI...")
            response = generate(model="qwen3:8b", prompt=f"""
                                   You review summaries for a location-guessing game.
                                   
                                   Target location: {location}
                                   Summary to review: <summary>{event['summary']}</summary>
                                   
                                   Answer yes if the summary names the target location, uses a recognizable alias for it, or names a smaller place within it that gives away the target. 
                                   For example, if the target is a state, naming a city in that state counts as yes.
                                   
                                   Answer no if the summary gives only broad clues, such as a country, a large region, or general context, without naming the target or a smaller place that gives it away.
                                   
                                   If uncertain, answer yes so the summary can be reviewed and potentially revised.
                                   
                                   Output exactly one word: yes or no. Do not include punctuation or explanation.
                                   """).response.strip().casefold()

            if response == "no":
                print("No location leak detected.")
                continue
            if response != "yes":
                print(f"Article #{article_number}: unexpected AI answer {response!r}; skipped.")
                continue

            suggestion = generate(model="qwen3:8b", prompt=f"""
                                    Rewrite the summary below for a location-guessing game. Keep its main event, meaning, and supported facts, while removing details that reveal the target location.
                                    
                                    Target location: {location}
                                    Original summary: <summary>{event['summary']}</summary>
                                    
                                    Instructions:
                                    - Replace the target location's name and recognizable aliases with the exact token [REDACTED]. Do not write the target location anywhere else.
                                    - Also replace any smaller, named place in the summary that would give away the target with [REDACTED]. Keep broad geographic clues when they do not reveal the target.
                                    - Preserve the original facts and level of detail. Do not add facts, speculate, or change what happened.
                                    - Keep the result concise and readable.
                                    - Return only the revised summary, with no label, quotation marks, or explanation.
                                    """).response.strip()

            item = {
                "event_id": event["id"],
                "location": location,
                "original_summary": event["summary"],
                "proposed_summary": suggestion,
                "status": "pending",
            }
            queue.write(json.dumps(item, ensure_ascii=False) + "\n")
            queue.flush()
            existing_ids.add(event["id"])
            added += 1
            print(f"Flagged article #{article_number}; suggestion saved.")

    print(f"Done. Added {added} flagged article(s) to {QUEUE_FILE.name}.")


if __name__ == "__main__":
    index()
