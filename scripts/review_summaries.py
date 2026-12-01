import json
import os
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client
from datetime import datetime


load_dotenv()

QUEUE_FILE = Path(__file__).with_name("summary_review_queue.jsonl")


def save_queue(items):
    temporary_file = QUEUE_FILE.with_suffix(".jsonl.tmp")
    with temporary_file.open("w", encoding="utf-8") as queue:
        for item in items:
            queue.write(json.dumps(item, ensure_ascii=False) + "\n")
    temporary_file.replace(QUEUE_FILE)


def main():
    if not QUEUE_FILE.exists():
        print(f"No review queue found: {QUEUE_FILE}")
        return

    with QUEUE_FILE.open(encoding="utf-8") as queue:
        items = [json.loads(line) for line in queue if line.strip()]

    pending = [item for item in items if item.get("status") == "pending"]
    if not pending:
        print("No pending suggestions to review.")
        return

    supabase = create_client(
        os.environ["SUPABASE_URL"],
        os.environ["SUPABASE_SECRET_KEY"],
    )

    for number, item in enumerate(pending, start=1):
        print(f"\nSuggestion {number} of {len(pending)}")
        print(f"Location: {item['location']}")
        print(f"Original: {item['original_summary']}")
        print(f"Proposed: {item['proposed_summary']}")
        choice = input("Accept and update database? (y/n/s=skip/q=quit/d=delete): ").strip().lower()

        if choice == "q":
            break
        if choice == "s":
            continue
        if choice not in {"y", "n", "d", "q"}:
            print("Please enter y, n, s, q, or d. This suggestion remains pending.")
            continue

        if choice == "y":
            try:
                supabase.table("game_events").update(
                    {"summary": item["proposed_summary"]}
                ).eq("id", item["event_id"]).execute()
                item["status"] = "accepted"
                print("Saved to database.")

                supabase.table("game_events").update(
                    {"updated_at": datetime.now()}
                ).eq("id", item["event_id"]).execute()

            except Exception as e:
                    print(f"Error saving to database: {e}")
        elif choice == "d":
            try:
                supabase.table("game_events").delete().eq("id", item["event_id"]).execute()
                item["status"] = "deleted"
                print("Deleted from database.")
                supabase.table("event_answers").delete().eq("event_id", item["event_id"]).execute()
            except Exception as e:
                print(f"Error deleting from database: {e}")
        else:
            item["status"] = "rejected"
            print("Marked rejected; database unchanged.")

        save_queue(items)

    remaining = sum(item.get("status") == "pending" for item in items)
    print(f"Review session finished. {remaining} suggestion(s) remain pending.")


if __name__ == "__main__":
    main()
