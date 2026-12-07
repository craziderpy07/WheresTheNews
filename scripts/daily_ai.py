import os
from google import genai
from google.genai import types
from enum import Enum
from config import load_environment
import time

load_environment()
client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])

class LeakStatus(str, Enum):
    LEAK = "LEAK"
    SAFE = "SAFE"


def generate_headline(summary, category=None):
    try:
        prompt = f"""
Create a short news headline for the event below.

Rules:
- English only.
- 4 to 10 words.
- Do not invent information.
- Do not mention any geographic location.
- Do not reveal or guess text represented by [REDACTED].
- Return ONLY the headline.

Category: {category or "Unknown"}

Event:
{summary}
"""
        time.sleep(5)
        response = client.models.generate_content(
            model=os.environ["GEMINI_MODEL"],
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.2,
                max_output_tokens=30,
            ),
        )
        print("Ai Headline Generated")
        headline = response.text.strip()
        return headline.strip('"').strip("'")

    except Exception as error:
        print(f"AI headline generation failed: {error}")
        return "News Event"

def adjust_summaries(summary, location):
    try:
        prompt = f"""
                                    Edit the summary below for a location-guessing game.
                                    
                                    Target location: {location}
                                    Original summary: {summary}
                                    
                                    Instructions:
                                    - You are not to alter anything on the summary except by Replacing a word or phrase with [REDACTED]
                                    - You will only replace the target location's name and recognizable aliases with the exact token [REDACTED].
                                    - Also replace any smaller, named place in the summary that would give away the target with [REDACTED]. 
                                    - Keep broad geographic clues or names of people like politions.
                                    - Return only the altered summary, with no label, quotation marks, or explanation.
                                    """
        time.sleep(5)
        response = client.models.generate_content(
            model=os.environ["GEMINI_MODEL"],
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.2,
                max_output_tokens=150,
            ),
        )
        print("Ai Summary Adjusted")

        new_summary = response.text.strip()
        return new_summary.strip('"').strip("'")

    except Exception as error:
        print(f"AI summary redaction failed: {error}")
        return None

def detect_leak(text, location):
    prompt = f"""
        Target location: {location}
        Text: {text}

        Return LEAK if the text explicitly identifies the target
        location by its name, abbreviation, alias, or spelling variation.
        Return SAFE otherwise.
    """
    time.sleep(5)
    response = client.models.generate_content(
        model=os.environ["GEMINI_MODEL"],
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="text/x.enum",
            response_schema=LeakStatus,
            temperature=0
        )
    )
    if(LeakStatus(response.text) == LeakStatus.LEAK): 
        print("Leak Detected")
    return LeakStatus(response.text) == LeakStatus.LEAK