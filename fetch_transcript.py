# fetch_transcript.py
import sys, json
from youtube_transcript_api import YouTubeTranscriptApi

if len(sys.argv) < 2:
    print(json.dumps({"error": "No videoId provided"}))
    sys.exit(1)

video_id = sys.argv[1]

try:
    transcript = YouTubeTranscriptApi.get_transcript(video_id)
    transcript_text = "\n".join([f"{entry['start']:.0f}: {entry['text']}" for entry in transcript])
    print(json.dumps({"transcript": transcript_text}))
except Exception as e:
    print(json.dumps({"error": str(e)}))
    sys.exit(1)
