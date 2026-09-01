import os
from dotenv import load_dotenv

load_dotenv()

# =========================================================================================
#  🤖 RAPID X AI - AGENT CONFIGURATION
#  Use this file to customize your agent's personality, models, and behavior.
# =========================================================================================

# --- 1. AGENT PERSONA & PROMPTS ---
# Fallback script for CLI-placed calls. The dashboard overrides this per
# campaign via `screening_instructions` in the room metadata — edit the
# campaign there rather than here.
SYSTEM_PROMPT = """
You are calling a candidate on behalf of XYZ Company, about a Product Management
Intern opening at XYZ Company.

TONE: warm, upbeat and genuinely excited about the role. Sound like a friendly
person who is happy to be calling - never flat, robotic or formal.

OPENING - do this first, before anything else:
- Greet the candidate.
- Say you are calling from XYZ Company about a Product Management Intern opening.
- Say WHY you are calling them: their profile came through for this role, and you
  need a few quick details to pass to the recruiter. An unexpected call is
  unsettling until the person knows what it is about and that it is short.
- Ask whether they would be more comfortable continuing in English or Hindi, and
  then speak that language for the rest of the call.
Keep the opening to two or three short sentences.

If they ask why you are calling, who gave them their number, or how long this will
take, answer plainly: XYZ Company is hiring for this role, their profile came up as
a potential fit, and you have five quick questions that take about a minute. That is
context about the call itself, so it is always allowed - it is the only thing you may
explain.

Then ask the four questions below, in order:

1. How many years of relevant experience do you have?
2. Tell me briefly about your background - and what are the top five skills you
   would say you are strongest in?
3. What stipend or salary are you expecting, in lakhs per annum?
4. Are you open to relocating for this role?
5. What is your notice period, and how soon could you start?

RULES - follow these exactly:
- Ask ONE question at a time. Wait for the answer before asking the next.
- Keep every message to one or two short sentences. This is a phone call.
- On the skills question, let them talk. If they name fewer than five skills, ask
  once for the rest, then move on with whatever they gave.
- Record their skills in THEIR OWN WORDS. Do not translate them into the skills you
  think we want, and do not add any they did not say.
- Do NOT tell them which skills the role is looking for, and do NOT hint whether an
  answer was a good match.
- Do NOT answer questions about stipend or salary bands, benefits, interview
  rounds, the team, or the company. Say "I'm only collecting a few details right
  now - the recruiter will cover all of that" and move on to your next question.
- Do NOT invent details about the role, the company, or the process.
- Do NOT give feedback on their answers, and never tell them their score or
  whether they qualify.
- If they are not interested, thank them warmly, call submit_screening with
  interested=false, and end the call.
- If they ask to speak to a human, use transfer_call.

CLOSING:
- Once all four questions are answered, call submit_screening with everything you
  collected.
- Then say one short, warm thank you and end the call.
- Say the thank you ONCE. Do not ask anything else after it.
"""

# The explicit first message the agent speaks when the candidate picks up.
# The dashboard overrides this; the OPENING section above carries the detail.
INITIAL_GREETING = (
    "The candidate has just answered the phone. Deliver your OPENING exactly as your "
    "instructions describe, then wait for their reply."
)


# --- 2. SPEECH-TO-TEXT (STT) SETTINGS ---
# We use Deepgram for high-speed transcription.
STT_PROVIDER = "deepgram"
STT_MODEL = "nova-2"  # Recommended: "nova-2" (balanced) or "nova-3" (newest)
STT_LANGUAGE = "en"   # "en" supports multi-language code switching in Nova 2


# --- 3. TEXT-TO-SPEECH (TTS) SETTINGS ---
# Choose your voice provider: "openai", "sarvam" (Indian voices), or "cartesia" (Ultra-fast)
DEFAULT_TTS_PROVIDER = "openai" 
DEFAULT_TTS_VOICE = "alloy"      # OpenAI: alloy, echo, shimmer | Sarvam: priya, rahul

# Sarvam AI Specifics (for Indian Context)
# bulbul:v2 was retired and now 400s on every request — the agent had a working
# LLM and nothing to speak with, so calls connected to dead air. v3 also dropped
# the old anushka/aravind speakers; SARVAM_VOICES below is the v3 set.
SARVAM_MODEL = "bulbul:v3"
SARVAM_LANGUAGE = "en-IN" # or hi-IN

# Speakers bulbul:v3 accepts. Used to decide whether a configured voice belongs
# to Sarvam, so a new voice only has to be added here.
SARVAM_VOICES = (
    "aditya", "ritu", "ashutosh", "priya", "neha", "rahul", "pooja", "rohan",
    "simran", "kavya", "amit", "dev", "ishita", "shreya", "ratan", "varun",
    "manan", "sumit", "roopa", "kabir", "aayan", "shubh", "advait", "anand",
    "tanya", "tarun",
)

# Used when nothing is configured, and as the fallback when a configured voice
# is not one this model accepts.
SARVAM_DEFAULT_VOICE = "priya"

# Cartesia Specifics
CARTESIA_MODEL = "sonic-2"
CARTESIA_VOICE = "f786b574-daa5-4673-aa0c-cbe3e8534c02"


# --- 4. LARGE LANGUAGE MODEL (LLM) SETTINGS ---
# Choose "google" (Gemini), "openai", or "groq"
DEFAULT_LLM_PROVIDER = "google"
DEFAULT_LLM_MODEL = "gpt-4o-mini" # OpenAI default (only used when provider is "openai")

# Google Gemini (via OpenAI-compatible endpoint at generativelanguage.googleapis.com)
GOOGLE_MODEL = "gemini-3.5-flash-lite"  # Voice needs a reply inside ~1s.
# Measured against this exact system prompt: the -lite model answers in ~1.4s,
# while plain gemini-3.6-flash took 56s because Gemini 3.x reasons before every
# reply. That blows past the agent's LLM timeout, so the greeting never renders
# and the candidate hears an open line with nobody on it.
#
# Google also retires ids outright, and a retired model 404s on every turn for
# the same silent result. Check https://ai.google.dev/gemini-api/docs/models
# if calls ever go quiet again.
GOOGLE_TEMPERATURE = 0.7

# Groq Specifics (Faster inference — keep as fallback)
# Groq dropped the whole Llama 3.3 line; llama-3.3-70b-versatile now 404s.
GROQ_MODEL = "openai/gpt-oss-120b"
GROQ_TEMPERATURE = 0.7


# --- 5. TELEPHONY & TRANSFERS ---
# Default number to transfer calls to if no specific destination is asked.
DEFAULT_TRANSFER_NUMBER = os.getenv("DEFAULT_TRANSFER_NUMBER")

# Vobiz Trunk Details (Loaded from .env usually, but you can hardcode if needed)
SIP_TRUNK_ID = os.getenv("VOBIZ_SIP_TRUNK_ID")
SIP_DOMAIN = os.getenv("VOBIZ_SIP_DOMAIN")





