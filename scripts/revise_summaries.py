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
    for event in game_events:
            location = answers_dict.get(event['id'])
            response = generate(model="qwen3:0.6b", prompt = f"""
                                        You are reviewing a summary for a location guessing game.

                                        Target location: {location}
                                        Summary: {event['summary']}

                                        Decide whether the summary makes the target location too easy to identify.

                                        Rules:
                                        - Allow broad hints, such as the country, a general region, or contextual clues.
                                        - Say yes only if the summary directly names the target location, 
                                            or gives a more specific location that effectively reveals it.
                                        - For example, if the target is a state, naming its city or small region is too specific and should result in a yes.
                                        - Do not flag a clue just because it makes the location somewhat easier to guess.
                                        - If you are unsure, say no.

                                        Reply with exactly yes or no.
                                    """).response
            if(response.lower() == "no"): print("No")
            else: 
                new_summary = generate(model="qwen3:8b", prompt=f"""
                                                    Target location: {location}
                                                    Summary: {event['summary']} 

                                                    rephrase the summary to maintain its original meaning and context,
                                                     but alter the wording and structure to make the location less apparent.
                                                    Include the resolved location in the summary,
                                                      but replace it with \"[REDACTED]\"
                                                    Rules:
                                                    - Reply only with the rephrased summary, do not include any additional commentary or explanation.
                                                    - Keep the summary concise and clear.
                                                      """).response
                print(f"Location: {location}\n")
                print(f"Old summary: {event['summary']}\n")
                print(f"New summary: {new_summary}\n\n")
                print("Do you accept this new summary? (y/n)")
                accept = input().lower()
                if accept == "y":
                    print("Summary accepted.")
                else:
                    print("Summary rejected.")

if __name__ == '__main__':
    index()