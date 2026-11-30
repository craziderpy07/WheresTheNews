from ollama import generate
import os
from supabase import create_client, Client
from postgrest import APIError
from dotenv import load_dotenv

load_dotenv()

supabase: Client = create_client(
    os.environ.get("SUPABASE_URL"),
    os.environ.get("SUPABASE_SECRET_KEY")
)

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
            break

        start += page_size

    return rows

def index():
    try:
        game_events = fetch_all("game_events")
        event_answers = fetch_all("event_answers")
    except APIError as error:
        print(f"<p>Error loading data: {error.message}</p>")
        return

    answers_dict = {
        answer["event_id"]: answer["location_name"]
        for answer in event_answers
    }

    num_of_read = 0
    for event in game_events:
            num_of_read += 1
            print(f"Article# {num_of_read}")
            if(num_of_read < 146):
                continue
            location = answers_dict.get(event['id'])
            response = generate(model="qwen3:8b", prompt=f"""
                                    You review summaries for a location-guessing game.
                                    
                                    Target location: {location}
                                    Summary to review: <summary>{event['summary']}</summary>
                                    
                                    Answer yes if the summary names the target location, uses a recognizable alias for it, or names a smaller place within it that gives away the target. 
                                    For example, if the target is a state, naming a city in that state counts as yes.
                                    
                                    Answer no if the summary gives only broad clues, such as a country, a large region, or general context, without naming the target or a smaller place that gives it away.
                                    
                                    If uncertain, answer yes so the summary can be reviewed and potentially revised.
                                    
                                    Output exactly one word: yes or no. Do not include punctuation or explanation.
                                    """).response
            decision = response.strip().casefold()
            if decision == "no":
                print("No location leak detected.")
            elif decision == "yes":
                new_summary = generate(model="qwen3:8b", prompt=f"""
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
                print(f"Location: {location}\n")
                print(f"Old summary: {event['summary']}\n")
                print(f"New summary: {new_summary}\n\n")
                print("Do you accept this new summary? (y/n)")
                accept = input().strip().lower()
                if accept == "y":
                    response = (
                        supabase.table("game_events")
                        .update({"summary": new_summary})
                        .eq("id", event["id"])
                        .execute()
                    )
                else:
                    print("Summary rejected.")
            else:
                print(f"Unexpected review response {response!r}; skipping this event.")

if __name__ == '__main__':
    index()
