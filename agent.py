import os
import certifi

# Fix for macOS SSL Certificate errors - MUST be before other imports
os.environ['SSL_CERT_FILE'] = certifi.where()

import asyncio
import logging
import json
import aiohttp
from datetime import datetime, timezone
from dotenv import load_dotenv

from livekit import agents, api
from livekit.agents import AgentSession, Agent, RoomInputOptions
from livekit.plugins import (
    openai,
    cartesia,
    deepgram,
    noise_cancellation,
    silero,
    sarvam,
)
from livekit.agents import llm
from typing import Annotated, Optional

# Load environment variables
load_dotenv(".env")

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("outbound-agent")

import config

# Gemini's OpenAI-compatible endpoint rejects a request whose only message is
# the system prompt — "GenerateContentRequest.contents: contents is not
# specified" — and an opening line is exactly that shape: nobody has spoken yet.
# The greeting therefore failed on every Google-backed call and the candidate
# heard nothing until they spoke first. One user turn marking the pickup gives
# the request its contents, and reads the same way to Groq and OpenAI.
CALL_CONNECTED = "[The candidate has just picked up the phone.]"

# TRUNK ID - Now loaded from config.py
# You can find this by running 'python setup_trunk.py --list' or checking LiveKit Dashboard 


def _build_tts(config_provider: str = None, config_voice: str = None, config_language: str = None):
    """Configure the Text-to-Speech provider based on env vars or dynamic config."""
    # Priority: Config > Env Var > Default
    provider = (config_provider or os.getenv("TTS_PROVIDER", config.DEFAULT_TTS_PROVIDER)).lower()
    
    # A Sarvam speaker can only be spoken by Sarvam, so the voice settles the
    # provider regardless of what was configured. The dashboard now sends
    # tts_provider explicitly; this stays as the safety net for CLI calls and
    # for a voice picked straight out of .env.
    if config_voice in config.SARVAM_VOICES:
        provider = "sarvam"

    if provider == "cartesia":
        logger.info("Using Cartesia TTS")
        model = os.getenv("CARTESIA_TTS_MODEL", config.CARTESIA_MODEL)
        voice = os.getenv("CARTESIA_TTS_VOICE", config.CARTESIA_VOICE)
        return cartesia.TTS(model=model, voice=voice)
    
    if provider == "sarvam":
        logger.info(f"Using Sarvam TTS (Voice: {config_voice})")
        model = os.getenv("SARVAM_TTS_MODEL", config.SARVAM_MODEL)
        # Use dynamic voice or env var or default
        voice = config_voice or os.getenv("SARVAM_VOICE", config.SARVAM_DEFAULT_VOICE)
        # Sarvam rejects the whole request for an unknown speaker, which costs
        # the entire call rather than one setting. A dashboard still serving the
        # retired anushka/aravind list would do exactly that, so fall back to a
        # speaker this model definitely has and say so in the log.
        if voice not in config.SARVAM_VOICES:
            fallback = config.SARVAM_DEFAULT_VOICE
            logger.warning(
                f"Sarvam voice {voice!r} is not available on {model}; "
                f"falling back to {fallback!r}."
            )
            voice = fallback
        # The campaign's language wins: it is what the agent offered the
        # candidate, so the voice has to be able to speak it.
        language = config_language or os.getenv("SARVAM_LANGUAGE", config.SARVAM_LANGUAGE)
        logger.info(f"Sarvam TTS language: {language}")
        return sarvam.TTS(model=model, speaker=voice, target_language_code=language)

    if provider == "deepgram":
        logger.info("Using Deepgram TTS")
        model = os.getenv("DEEPGRAM_TTS_MODEL", "aura-asteria-en")
        return deepgram.TTS(model=model)

    # Default to OpenAI
    logger.info(f"Using OpenAI TTS (Voice: {config_voice})")
    model = os.getenv("OPENAI_TTS_MODEL", "tts-1")
    voice = config_voice or os.getenv("OPENAI_TTS_VOICE", config.DEFAULT_TTS_VOICE)
    return openai.TTS(model=model, voice=voice)


def _build_llm(config_provider: str = None):
    """Configure the LLM provider based on config or env vars."""
    provider = (config_provider or os.getenv("LLM_PROVIDER", config.DEFAULT_LLM_PROVIDER)).lower()

    if provider == "google" or provider == "gemini":
        logger.info("Using Google Gemini LLM")
        return openai.LLM(
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            api_key=os.getenv("GOOGLE_API_KEY"),
            model=os.getenv("GOOGLE_MODEL", config.GOOGLE_MODEL),
            temperature=float(os.getenv("GOOGLE_TEMPERATURE", str(config.GOOGLE_TEMPERATURE))),
        )

    if provider == "groq":
        logger.info("Using Groq LLM")
        return openai.LLM(
            base_url="https://api.groq.com/openai/v1",
            api_key=os.getenv("GROQ_API_KEY"),
            model=os.getenv("GROQ_MODEL", config.GROQ_MODEL),
            temperature=float(os.getenv("GROQ_TEMPERATURE", str(config.GROQ_TEMPERATURE))),
        )
    
    # Default to OpenAI
    logger.info("Using OpenAI LLM")
    return openai.LLM(model=config.DEFAULT_LLM_MODEL)



class CallTools(llm.ToolContext):
    def __init__(self, ctx: agents.JobContext, phone_number: str = None, base_metadata: dict = None):
        super().__init__(tools=[])
        self.ctx = ctx
        self.phone_number = phone_number
        self.base_metadata = base_metadata or {}
        self.submitted = False
        # Every line spoken, in order. Four numbers are not enough to trust a
        # score - whoever reads the shortlist needs to see what was actually said.
        self.transcript: list[dict] = []

    def record_line(self, role: str, text: str):
        text = (text or "").strip()
        if not text:
            return
        # Scene-setting we inject to satisfy Gemini, not something the candidate
        # said. It must never reach the hiring team's transcript.
        if text == CALL_CONNECTED:
            return
        self.transcript.append(
            {
                "role": "agent" if role == "assistant" else "candidate",
                "text": text,
                "at": datetime.now(timezone.utc).isoformat(),
            }
        )

    async def _publish(self, extra: dict) -> bool:
        """Merge into the room metadata the dashboard already polls."""
        merged = dict(self.base_metadata)
        merged.update(extra)
        try:
            await self.ctx.api.room.update_room_metadata(
                api.UpdateRoomMetadataRequest(
                    room=self.ctx.room.name,
                    metadata=json.dumps(merged),
                )
            )
            return True
        except Exception as e:
            logger.error(f"Failed to publish call data: {e}")
            return False

    async def _generate_assessment(self) -> dict | None:
        """
        A short written read on the call, from the transcript.

        Kept strictly separate from the score: the number stays deterministic
        arithmetic over the captured answers, and this is prose sitting beside
        it. Letting a model influence the marks would mean identical answers
        scoring differently on different runs.
        """
        if len(self.transcript) < 2:
            return None

        provider = (self.base_metadata.get("model_provider") or os.getenv("LLM_PROVIDER", "google")).lower()
        if provider in ("google", "gemini"):
            url = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
            key = os.getenv("GOOGLE_API_KEY")
            model = os.getenv("GOOGLE_MODEL", config.GOOGLE_MODEL)
        elif provider == "groq":
            url = "https://api.groq.com/openai/v1/chat/completions"
            key = os.getenv("GROQ_API_KEY")
            model = os.getenv("GROQ_MODEL", config.GROQ_MODEL)
        else:
            url = "https://api.openai.com/v1/chat/completions"
            key = os.getenv("OPENAI_API_KEY")
            model = config.DEFAULT_LLM_MODEL

        if not key:
            logger.warning("No API key for the assessment; skipping.")
            return None

        conversation = "\n".join(f"{l['role']}: {l['text']}" for l in self.transcript)
        role = self.base_metadata.get("role") or "the role"

        system = (
            "You are summarising a recruitment screening call for the hiring team. "
            "Report only what the transcript supports. Do not invent detail, do not "
            "guess at anything the candidate did not say, and do not recommend hiring "
            "or rejecting - that decision is not yours. "
            'Reply with JSON only: {"summary": string (2-3 sentences on how the call went), '
            '"sentiment": "positive"|"neutral"|"negative", '
            '"keyPoints": string[] (up to 4 short facts worth knowing), '
            '"concerns": string[] (up to 3, or empty if none - hesitation, contradictions, '
            "anything the team should verify)}"
        )

        try:
            timeout = aiohttp.ClientTimeout(total=10)
            async with aiohttp.ClientSession(timeout=timeout) as http:
                async with http.post(
                    url,
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={
                        "model": model,
                        "temperature": 0.2,  # Low: this is reporting, not writing.
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": system},
                            {
                                "role": "user",
                                "content": f"Screening call for {role}.\n\nTranscript:\n{conversation}",
                            },
                        ],
                    },
                ) as resp:
                    if resp.status != 200:
                        logger.error(f"Assessment failed: HTTP {resp.status} {await resp.text()}")
                        return None
                    body = await resp.json()

            parsed = json.loads(body["choices"][0]["message"]["content"])
            return {
                "summary": str(parsed.get("summary") or "").strip(),
                "sentiment": str(parsed.get("sentiment") or "neutral").lower(),
                "keyPoints": [str(x) for x in (parsed.get("keyPoints") or [])][:4],
                "concerns": [str(x) for x in (parsed.get("concerns") or [])][:3],
                "generatedAt": datetime.now(timezone.utc).isoformat(),
            }
        except Exception as e:
            # A missing report is a far better outcome than a failed call.
            logger.error(f"Could not generate assessment: {e}")
            return None

    async def _attach_assessment(self, answers: dict):
        assessment = await self._generate_assessment()
        if not assessment:
            return
        logger.info(f"Assessment: {assessment.get('sentiment')} — {assessment.get('summary', '')[:80]}")
        await self._publish(
            {"screening": answers, "transcript": self.transcript, "assessment": assessment}
        )

    async def flush_transcript(self):
        """
        Publish the transcript even when the call ended without a submission -
        a candidate who hangs up halfway still leaves something worth reading.
        """
        if not self.transcript or self.submitted:
            return
        logger.info(f"Flushing partial transcript ({len(self.transcript)} lines)")
        await self._publish({"transcript": self.transcript, "partial": True})

    @llm.function_tool(
        description=(
            "Record the candidate's screening answers. Call this exactly once, after the last "
            "question is answered, or immediately if the candidate says they are not interested. "
            "Leave a field out if the candidate genuinely did not answer that question — never guess. "
            "top_skills must be the skills the candidate named, in their own words, and notes should "
            "carry the background they described."
        )
    )
    async def submit_screening(
        self,
        interested: bool,
        years_experience: Optional[float] = None,
        top_skills: Optional[list[str]] = None,
        expected_salary_lpa: Optional[float] = None,
        open_to_relocation: Optional[bool] = None,
        notice_period_days: Optional[int] = None,
        notes: Optional[str] = None,
    ):
        """
        Publish the answers onto the room metadata.

        The dashboard already polls room state for live call status, so writing
        here means results reach it with no extra webhook, no database, and
        nothing to configure — it works identically on localhost and Vercel.
        """
        if self.submitted:
            logger.info("submit_screening called twice; ignoring the second call.")
            return "Already recorded."

        answers = {
            "interested": interested,
            "yearsExperience": years_experience,
            # Kept verbatim. The dashboard matches these against the role's
            # desired skills; rewording them here would bias that match.
            "topSkills": [s.strip() for s in (top_skills or []) if s and s.strip()] or None,
            "expectedSalaryLpa": expected_salary_lpa,
            "openToRelocation": open_to_relocation,
            "noticePeriodDays": notice_period_days,
            "notes": notes,
            "capturedAt": datetime.now(timezone.utc).isoformat(),
        }
        logger.info(f"Screening answers captured: {answers}")

        # Merge, don't replace — the room metadata also carries the prompt and
        # phone number that the dashboard wrote when it created the room.
        if not await self._publish({"screening": answers, "transcript": self.transcript}):
            return "Could not save the answers, but continue and end the call politely."
        self.submitted = True

        # Write the report while the agent says goodbye, so it costs no extra
        # airtime. It re-publishes with the assessment attached when ready.
        asyncio.create_task(self._attach_assessment(answers))

        # Don't leave the line open once there is nothing left to ask — an idle
        # SIP leg is billed like any other. Long enough for the report to land.
        asyncio.create_task(self._end_call_after(15))
        return "Recorded. Thank the candidate briefly and end the call."

    async def _end_call_after(self, seconds: int):
        await asyncio.sleep(seconds)
        logger.info("Screening complete; ending call.")
        self.ctx.shutdown()

    @llm.function_tool(description="Transfer the call to a human support agent or another phone number.")
    async def transfer_call(self, destination: Optional[str] = None):
        """
        Transfer the call.
        """
        if destination is None:
            destination = config.DEFAULT_TRANSFER_NUMBER
            if not destination:
                 return "Error: No default transfer number configured."
        if "@" not in destination:
            # If no domain is provided, append the SIP domain
            if config.SIP_DOMAIN:
                # Ensure clean number (strip tel: or sip: prefix if present but no domain)
                clean_dest = destination.replace("tel:", "").replace("sip:", "")
                destination = f"sip:{clean_dest}@{config.SIP_DOMAIN}"
            else:
                # Fallback to tel URI if no domain configured
                if not destination.startswith("tel:") and not destination.startswith("sip:"):
                     destination = f"tel:{destination}"
        elif not destination.startswith("sip:"):
             destination = f"sip:{destination}"
        
        logger.info(f"Transferring call to {destination}")
        
        # Determine the participant identity
        # For outbound calls initiated by this agent, the participant identity is typically "sip_<phone_number>"
        # For inbound, we might need to find the remote participant.
        participant_identity = None
        
        # If we stored the phone number from metadata, we can construct the identity
        if self.phone_number:
            participant_identity = f"sip_{self.phone_number}"
        else:
            # Try to find a participant that is NOT the agent
            for p in self.ctx.room.remote_participants.values():
                participant_identity = p.identity
                break
        
        if not participant_identity:
            logger.error("Could not determine participant identity for transfer")
            return "Failed to transfer: could not identify the caller."

        try:
            logger.info(f"Transferring participant {participant_identity} to {destination}")
            await self.ctx.api.sip.transfer_sip_participant(
                api.TransferSIPParticipantRequest(
                    room_name=self.ctx.room.name,
                    participant_identity=participant_identity,
                    transfer_to=destination,
                    play_dialtone=False
                )
            )
            return "Transfer initiated successfully."
        except Exception as e:
            logger.error(f"Transfer failed: {e}")
            return f"Error executing transfer: {e}"


class OutboundAssistant(Agent):
    """
    An AI agent tailored for outbound calls.

    The dashboard sends a per-campaign screening script in the room metadata.
    config.SYSTEM_PROMPT is only the fallback for CLI-placed calls.
    """
    def __init__(self, tools: list, instructions: str = None) -> None:
        super().__init__(
            instructions=instructions or config.SYSTEM_PROMPT,
            tools=tools,
        )




# A SIP leg reports itself through the `sip.callStatus` participant attribute,
# which runs dialing -> ringing -> active, then hangup. Only "active" means a
# human is on the line.
_ANSWERED = "active"
_CALL_OVER = ("hangup", "failed", "automation")


class CallNotAnswered(Exception):
    """The far end hung up, was busy, or the carrier rejected the leg."""


async def _deliver_opening(session) -> None:
    """Speak the opening line, now that the candidate is actually on the line."""
    await session.generate_reply(
        user_input=CALL_CONNECTED,
        instructions=config.INITIAL_GREETING,
    )


async def _wait_until_answered(participant, timeout: float = 90) -> None:
    """
    Block until the carrier reports the call as picked up.

    LiveKit adds the SIP participant to the room as soon as it starts dialling,
    so `wait_for_participant()` returns while the phone is still ringing. The
    dashboard's own status route makes the same distinction — it shows "ringing"
    for a SIP participant that is present but not yet ACTIVE.
    """
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    while loop.time() < deadline:
        status = participant.attributes.get("sip.callStatus")
        if status == _ANSWERED:
            return
        if status in _CALL_OVER:
            raise CallNotAnswered(f"call ended before pickup ({status})")
        await asyncio.sleep(0.2)
    raise asyncio.TimeoutError


async def entrypoint(ctx: agents.JobContext):
    """
    Main entrypoint for the agent.
    
    For outbound calls:
    1. Checks for 'phone_number' in the job metadata.
    2. Connects to the room.
    3. Initiates the SIP call to the phone number.
    4. Waits for answer before speaking.
    """
    # Connect before reading anything off the room. Until this returns, ctx.room
    # holds an empty RoomInfo, so `ctx.room.metadata` is "" and `ctx.room.name`
    # is blank — the room-metadata block below would silently find nothing.
    # AgentSession.start() would connect for us, but only later, which is too
    # late for the config we need to build the session in the first place.
    await ctx.connect()
    logger.info(f"Connected to room: {ctx.room.name}")

    # parse the phone number AND config from the metadata
    phone_number = None
    config_dict = {}
    
    # Check Job Metadata (Legacy/Dispatch)
    try:
        if ctx.job.metadata:
            data = json.loads(ctx.job.metadata)
            phone_number = data.get("phone_number")
            config_dict = data
    except Exception:
        pass
        
    # Check Room Metadata (Dashboard/Route.ts) - Overrides Job Metadata if present
    try:
        if ctx.room.metadata:
            data = json.loads(ctx.room.metadata)
            if data.get("phone_number"):
                phone_number = data.get("phone_number")
            config_dict.update(data) # Merge configs
    except Exception:
        logger.warning("No valid JSON metadata found in Room.")

    # The dashboard builds the screening script from the campaign criteria and
    # sends it here; `user_prompt` is the free-text fallback for CLI calls.
    instructions = config_dict.get("screening_instructions") or config_dict.get("user_prompt") or None

    # Initialize function context
    fnc_ctx = CallTools(ctx, phone_number, base_metadata=config_dict)

    # A hang-up mid-call still leaves a readable transcript behind.
    ctx.add_shutdown_callback(fnc_ctx.flush_transcript)

    # Initialize the Agent Session with plugins
    session = AgentSession(
        vad=silero.VAD.load(),
        stt=deepgram.STT(model=config.STT_MODEL, language=config.STT_LANGUAGE), 
        llm=_build_llm(config_dict.get("model_provider")),
        # `model_provider` names the LLM ("google"/"groq"/"openai"), not the
        # voice vendor. Passing it here made _build_tts fall through to OpenAI
        # for every Gemini and Groq call, ignoring TTS_PROVIDER entirely — and
        # calls went silent whenever OPENAI_API_KEY was not set.
        tts=_build_tts(
            config_dict.get("tts_provider"),
            config_dict.get("voice_id"),
            config_dict.get("language"),
        ),
    )

    @session.on("conversation_item_added")
    def _on_item(ev):
        # Fires for each completed turn on both sides. AgentHandoff items have
        # no text_content, so guard rather than assume a ChatMessage.
        item = getattr(ev, "item", None)
        text = getattr(item, "text_content", None)
        if text:
            fnc_ctx.record_line(getattr(item, "role", "assistant"), text)

    # Start the session
    await session.start(
        room=ctx.room,
        agent=OutboundAssistant(
            tools=list(fnc_ctx.function_tools.values()),
            instructions=instructions,
        ),
        room_input_options=RoomInputOptions(
            noise_cancellation=noise_cancellation.BVCTelephony(),
            close_on_disconnect=True, # Close room when agent disconnects
        ),
    )

    # Logic to dial out:
    # 1. If 'phone_number' is present, we MIGHT need to dial.
    # 2. Check if a SIP participant is already in the room (Dashboard dispatch case).
    
    # The dashboard dials the number itself and sets agent_dials=False. It
    # dispatches this agent *before* dialling so we are already in the room when
    # the callee picks up, which means the room is legitimately empty right now.
    # Without this flag we would read that emptiness as "nobody called yet" and
    # dial the same number a second time.
    dispatcher_dials = config_dict.get("agent_dials", True) is False

    should_dial = False
    if phone_number and not dispatcher_dials:
        # Check if any remote participant looks like our user (sip_PHONE)
        user_already_here = False
        for p in ctx.room.remote_participants.values():
            if f"sip_{phone_number}" in p.identity or "sip_" in p.identity:
                user_already_here = True
                break

        if not user_already_here:
            should_dial = True
            logger.info("User not in room. Agent will initiate dial-out.")
        else:
            logger.info("User already in room. Greeting only.")

    if should_dial:
        logger.info(f"Initiating outbound SIP call to {phone_number}...")
        try:
            # Create a SIP participant to dial out
            # This effectively "calls" the phone number and brings them into this room
            # --- CONNECTING TO THE PHONE NETWORK ---
            # This step actually "dials" the number using Vobiz (SIP Trunk).
            # It invites the phone number into this digital room.
            await ctx.api.sip.create_sip_participant(
                api.CreateSIPParticipantRequest(
                    room_name=ctx.room.name,
                    sip_trunk_id=config.SIP_TRUNK_ID,
                    sip_call_to=phone_number,
                    participant_identity=f"sip_{phone_number}", # Unique ID for the SIP user
                    wait_until_answered=True, # Important: Wait for pickup before continuing
                )
            )
            logger.info("Call answered! Agent is now listening.")

            # wait_until_answered above means the callee really is on the line,
            # so speak first rather than waiting for them to say "Hello?".
            await _deliver_opening(session)

        except Exception as e:
            logger.error(f"Failed to place outbound call: {e}")
            # Ensure we clean up if the call fails
            ctx.shutdown()
    elif dispatcher_dials:
        # The phone is ringing but nobody has answered yet. Greeting now would
        # play the introduction into an empty room and the callee would hear
        # nothing but silence when they finally pick up.
        logger.info("Waiting for the callee to answer...")
        try:
            participant = await asyncio.wait_for(ctx.wait_for_participant(), timeout=90)
            # The SIP participant is put in the room the moment dialling starts,
            # so its arrival only means the phone is ringing. Waiting on that
            # alone spent the whole opening into a ringing handset, and the
            # candidate picked up to an agent that had already finished talking.
            await _wait_until_answered(participant, timeout=90)
            logger.info(f"Callee answered ({participant.identity}). Greeting.")
            # Defer to the OPENING section of the campaign script rather than a
            # generic greeting here — that is where the candidate's name, the
            # role, and the English-or-Hindi question live.
            await _deliver_opening(session)
        except asyncio.TimeoutError:
            logger.warning("Callee never answered within 90s. Ending the job.")
            ctx.shutdown()
        except CallNotAnswered as e:
            logger.info(f"No conversation to have: {e}")
            ctx.shutdown()
    else:
        # Inbound calls, or a room the user was already sitting in.
        logger.info("Participant already present. Greeting immediately.")
        await _deliver_opening(session)


if __name__ == "__main__":
    # `agent.py start` runs in production mode, where the worker refuses jobs
    # once machine load passes 0.7. On a laptop that is also running the
    # dashboard and a browser, baseline load already sits near that line, so the
    # worker flaps in and out of availability and LiveKit has nobody to give the
    # job to — the phone rings and the caller hears silence.
    #
    # Raise it (1.0 disables the gate) when the box is dedicated to one worker.
    # Shedding load only helps if another worker can pick the job up; with a
    # single worker, refusing it just drops the call.
    load_threshold = float(os.getenv("LIVEKIT_LOAD_THRESHOLD", "1.0"))
    logger.info(f"Worker load threshold: {load_threshold}")

    # The agent name "outbound-caller" is used by the dispatch script to find this worker
    agents.cli.run_app(
        agents.WorkerOptions(
            entrypoint_fnc=entrypoint,
            agent_name=os.getenv("LIVEKIT_AGENT_NAME", "outbound-caller"),
            load_threshold=load_threshold,
        )
    )





