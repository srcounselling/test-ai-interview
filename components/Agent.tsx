"use client";

import Image from "next/image";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { continueConversation, startInterview } from "@/lib/langchain";
import { createFeedback } from "@/lib/actions/general.action";
import { cn } from "@/lib/utils";

enum CallStatus {
  INACTIVE = "INACTIVE",
  CONNECTING = "CONNECTING",
  ACTIVE = "ACTIVE",
  FINISHED = "FINISHED",
}

interface SavedMessage {
  role: "user" | "system" | "assistant";
  content: string;
}

const Agent = ({
  userName,
  userId,
  interviewId,
  feedbackId,
  type,
  questions,
  interview, // Add interview prop for context
}: AgentProps) => {
  const router = useRouter();
  const [callStatus, setCallStatus] = useState<CallStatus>(CallStatus.INACTIVE);
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [currentTranscript, setCurrentTranscript] = useState("");
  const [aiCurrentlySpokenText, setAiCurrentlySpokenText] = useState("");
  const [isGeneratingFeedback, setIsGeneratingFeedback] = useState(false);
  const [autoRecordingEnabled, setAutoRecordingEnabled] = useState(true);
  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);
  const silenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const autoStartTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    synthRef.current = window.speechSynthesis;
    return () => {
      if (synthRef.current) {
        synthRef.current.cancel();
      }
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
      }
      if (autoStartTimerRef.current) {
        clearTimeout(autoStartTimerRef.current);
      }
    };
  }, []);

  const speak = (text: string) => {
    return new Promise<void>((resolve) => {
      if (!synthRef.current) {
        console.error("Speech synthesis not supported");
        resolve();
        return;
      }

      // Cancel any ongoing speech
      synthRef.current.cancel();

      const utterance = new SpeechSynthesisUtterance(text);

      // Configure voice settings for natural, less robotic sound
      utterance.rate = 0.85; // Slightly slower for more natural pace
      utterance.pitch = 0.95; // Slightly lower pitch for warmth
      utterance.volume = 0.9;

      // Get available voices and prefer natural-sounding voices
      const voices = synthRef.current.getVoices();

      // Priority order for better voice quality
      const preferredVoiceNames = [
        "Samantha",
        "Karen",
        "Moira",
        "Ava",
        "Susan",
        "Allison",
        "Google UK English Female",
        "Microsoft Zira",
        "Alex",
      ];

      let preferredVoice = null;

      // First try to find voices by name
      for (const voiceName of preferredVoiceNames) {
        preferredVoice = voices.find((voice) =>
          voice.name.toLowerCase().includes(voiceName.toLowerCase())
        );
        if (preferredVoice) break;
      }

      // Fallback to female English voices
      if (!preferredVoice) {
        preferredVoice = voices.find(
          (voice) =>
            voice.lang.includes("en") &&
            (voice.name.toLowerCase().includes("female") ||
              voice.name.toLowerCase().includes("woman"))
        );
      }

      // Final fallback to any English voice
      if (!preferredVoice) {
        preferredVoice = voices.find((voice) => voice.lang.includes("en"));
      }

      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      utterance.onstart = () => {
        setIsSpeaking(true);
        setAiCurrentlySpokenText(text);
      };

      utterance.onend = () => {
        setIsSpeaking(false);
        setAiCurrentlySpokenText("");

        // Auto-start recording after AI finishes speaking (if interview is active)
        if (
          callStatus === CallStatus.ACTIVE &&
          autoRecordingEnabled &&
          !isListening
        ) {
          autoStartTimerRef.current = setTimeout(() => {
            startListening();
          }, 1000); // 1 second delay to ensure clean transition
        }

        resolve();
      };

      utterance.onerror = (event) => {
        console.error("Speech synthesis error:", event);
        setIsSpeaking(false);
        setAiCurrentlySpokenText("");

        // Try to recover from speech errors
        if (event.error === "network") {
          console.log("Network error in speech synthesis, retrying...");
          setTimeout(() => {
            if (synthRef.current && !synthRef.current.speaking) {
              synthRef.current.speak(utterance);
            }
          }, 1000);
        }

        resolve();
      };

      synthRef.current.speak(utterance);
    });
  };

  useEffect(() => {
    const handleGenerateFeedback = async (messages: SavedMessage[]) => {
      if (type === "generate" || !interviewId) {
        router.push("/");
        return;
      }

      // Filter meaningful conversation for feedback
      const meaningfulMessages = messages.filter(
        (msg) =>
          !msg.content.toLowerCase().includes("welcome") &&
          !msg.content.toLowerCase().includes("let's begin") &&
          msg.content.trim().length > 10
      );

      if (meaningfulMessages.length >= 2) {
        try {
          const { success } = await createFeedback({
            interviewId: interviewId!,
            userId: userId!,
            transcript: meaningfulMessages,
            feedbackId,
          });

          if (success) {
            router.push(`/interview/${interviewId}/feedback`);
          } else {
            console.log("Error saving feedback");
            router.push("/");
          }
        } catch (error) {
          console.error("Error in feedback generation:", error);
          router.push("/");
        }
      } else {
        console.log("Not enough meaningful conversation for feedback");
        router.push("/");
      }
    };

    if (callStatus === CallStatus.FINISHED) {
      handleGenerateFeedback(messages);
    }
  }, [callStatus, feedbackId, interviewId, messages, router, type, userId]);

  const handleCall = async () => {
    setCallStatus(CallStatus.ACTIVE);

    if (type === "generate") {
      // Handle interview generation flow
      return;
    }

    // Start the interview with AI-generated opening
    try {
      const interviewContext = interview || {
        role: "Software Engineer",
        level: "Mid-level",
        techstack: ["JavaScript", "React"],
        type: "Technical",
      };

      const openingResponse = await startInterview(
        interviewContext.role,
        interviewContext.level,
        interviewContext.techstack,
        interviewContext.type
      );

      setMessages([{ role: "assistant", content: openingResponse }]);

      await speak(openingResponse);
    } catch (error) {
      console.error("Error starting interview:", error);
      const fallbackMessage =
        "Hello! Welcome to your interview. Let's begin. Can you tell me a bit about yourself?";
      setMessages([{ role: "assistant", content: fallbackMessage }]);
      await speak(fallbackMessage);
    }
  };
  const handleDisconnect = async () => {
    // Prevent multiple calls
    if (isGeneratingFeedback) return;

    setCallStatus(CallStatus.FINISHED);
    setIsGeneratingFeedback(true);

    // Stop all voice activities and timers
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    if (synthRef.current) {
      synthRef.current.cancel();
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
    }
    if (autoStartTimerRef.current) {
      clearTimeout(autoStartTimerRef.current);
    }
    setIsListening(false);
    setIsSpeaking(false);
    setCurrentTranscript("");
    setAiCurrentlySpokenText("");

    // Generate feedback if we have meaningful conversation
    if (messages.length >= 2 && type !== "generate" && interviewId) {
      // Filter out welcome messages for feedback generation
      const conversationMessages = messages.filter(
        (msg) =>
          !msg.content.toLowerCase().includes("welcome") &&
          !msg.content.toLowerCase().includes("let's begin") &&
          !msg.content.toLowerCase().includes("hello") &&
          msg.content.trim().length > 10
      );

      if (conversationMessages.length >= 2) {
        try {
          // Show feedback generation message
          await speak(
            "Thank you for the interview. I'm now generating your feedback. Please wait a moment."
          );

          const { success } = await createFeedback({
            interviewId: interviewId!,
            userId: userId!,
            transcript: conversationMessages,
            feedbackId,
          });

          if (success) {
            router.push(`/interview/${interviewId}/feedback`);
            return;
          }
        } catch (error) {
          console.error("Error generating feedback:", error);
          await speak(
            "There was an error generating your feedback. You'll be redirected to the dashboard."
          );
        }
      } else {
        await speak(
          "The interview was too short to generate meaningful feedback. You'll be redirected to the dashboard."
        );
      }
    }

    // Fallback navigation
    setTimeout(() => {
      router.push("/");
    }, 2000);
  };

  const startListening = () => {
    if (isListening || isSpeaking) return;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.error("Speech recognition not supported");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    let finalTranscriptAccumulated = "";
    let lastSpeechTime = Date.now();

    recognition.onstart = () => {
      setIsListening(true);
      setCurrentTranscript("");
      lastSpeechTime = Date.now();
    };

    recognition.onend = () => {
      setIsListening(false);
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
      }
    };

    recognition.onerror = (event: any) => {
      console.error("Speech recognition error:", event.error);
      setIsListening(false);
      setCurrentTranscript("");

      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
      }

      if (event.error === "not-allowed") {
        alert(
          "Microphone access denied. Please allow microphone access and try again."
        );
      } else if (event.error === "no-speech") {
        // Don't show alert for no-speech, it's expected in auto-mode
        console.log("No speech detected, will auto-retry");
      }
    };

    recognition.onresult = async (event: any) => {
      let interimTranscript = "";
      let finalTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += transcript;
          finalTranscriptAccumulated += transcript;
        } else {
          interimTranscript += transcript;
        }
      }

      // Update current display with both final and interim
      setCurrentTranscript(finalTranscriptAccumulated + interimTranscript);

      // Reset silence timer when speech is detected
      if (interimTranscript.trim() || finalTranscript.trim()) {
        lastSpeechTime = Date.now();

        // Clear existing silence timer
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
        }

        // Set new silence timer for auto-submit after 5 seconds of silence
        silenceTimerRef.current = setTimeout(() => {
          if (finalTranscriptAccumulated.trim()) {
            processTranscript(finalTranscriptAccumulated.trim());
            recognition.stop();
          }
        }, 5000); // 5 seconds of silence
      }

      // If we have a final result and significant speech, process it
      if (
        finalTranscript.trim() &&
        finalTranscriptAccumulated.trim().length > 10
      ) {
        // Clear the silence timer since we're processing now
        if (silenceTimerRef.current) {
          clearTimeout(silenceTimerRef.current);
        }

        processTranscript(finalTranscriptAccumulated.trim());
        recognition.stop();
      }
    };

    recognition.start();
  };

  const processTranscript = async (transcript: string) => {
    setIsListening(false);
    setCurrentTranscript("");

    const newMessages: SavedMessage[] = [
      ...messages,
      { role: "user", content: transcript },
    ];
    setMessages(newMessages);

    try {
      const interviewContext = interview || {
        role: "Software Engineer",
        level: "Mid-level",
        techstack: ["JavaScript", "React"],
        type: "Technical",
      };

      const response = await continueConversation(
        newMessages,
        transcript,
        interviewContext
      );
      const assistantResponse = response as string;
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: assistantResponse },
      ]);
      await speak(assistantResponse);
    } catch (error) {
      console.error("Error getting AI response:", error);
      let errorMessage =
        "I apologize, but I'm having trouble processing your response. Could you please try again?";

      if (error instanceof Error) {
        if (error.message.includes("System message")) {
          errorMessage =
            "There was a technical issue with the conversation flow. Let me restart our discussion.";
        } else if (error.message.includes("API")) {
          errorMessage =
            "I'm having trouble connecting to the AI service. Please try again in a moment.";
        }
      }

      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: errorMessage },
      ]);
      await speak(errorMessage);
    }
  };

  const handleListen = () => {
    if (isListening) {
      // Stop current recording
      recognitionRef.current?.stop();
      setIsListening(false);
      setCurrentTranscript("");
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
      }
      return;
    }

    startListening();
  };

  return (
    <>
      <div className="call-view">
        {/* AI Interviewer Card */}
        <div className="card-interviewer">
          <div className="avatar">
            <Image
              src="/ai-avatar.png"
              alt="profile-image"
              width={65}
              height={54}
              className="object-cover"
            />
            {isSpeaking && <span className="animate-speak" />}
          </div>
          <h3>AI Interviewer</h3>
        </div>

        {/* User Profile Card */}
        <div className="card-border">
          <div className="card-content">
            <Image
              src="/user-avatar.png"
              alt="profile-image"
              width={539}
              height={539}
              className="rounded-full object-cover size-[120px]"
            />
            <h3>{userName}</h3>
          </div>
        </div>
      </div>

      {/* Current Speaking Display - Only show what's currently being said */}
      {(currentTranscript || aiCurrentlySpokenText) && (
        <div className="transcript-border">
          <div className="transcript">
            <h4 className="text-sm font-semibold text-gray-400 mb-2">
              Current Speech
            </h4>
            {aiCurrentlySpokenText && (
              <div className="text-primary-200 mb-2 p-3 rounded-lg bg-primary-100/10 animate-pulse border-l-4 border-primary-200">
                <strong className="text-primary-300">🤖 AI Speaking: </strong>
                <span className="text-lg">{aiCurrentlySpokenText}</span>
              </div>
            )}
            {currentTranscript && (
              <div className="text-blue-400 mb-2 p-3 rounded-lg bg-blue-100/10 animate-pulse border-l-4 border-blue-400">
                <strong className="text-blue-300">🎤 You Speaking: </strong>
                <span className="text-lg">{currentTranscript}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full Conversation History - Collapsible */}
      {messages.length > 1 && (
        <div className="transcript-border mt-4">
          <details className="group">
            <summary className="cursor-pointer text-sm font-semibold text-gray-400 mb-2 hover:text-gray-300 transition-colors">
              📝 View Full Conversation (
              {
                messages.filter((msg, index) => {
                  // Count meaningful messages only
                  if (
                    index === 0 &&
                    msg.role === "assistant" &&
                    (msg.content.toLowerCase().includes("welcome") ||
                      msg.content.toLowerCase().includes("hello"))
                  ) {
                    return false;
                  }
                  return true;
                }).length
              }{" "}
              messages)
            </summary>
            <div className="transcript max-h-60 overflow-y-auto">
              {messages
                .filter((msg, index) => {
                  // Hide the initial welcome message from transcript
                  if (
                    index === 0 &&
                    msg.role === "assistant" &&
                    (msg.content.toLowerCase().includes("welcome") ||
                      msg.content.toLowerCase().includes("hello"))
                  ) {
                    return false;
                  }
                  return true;
                })
                .map((msg, index) => (
                  <p
                    key={index}
                    className={cn(
                      "mb-2 p-2 rounded transition-opacity duration-500 opacity-0",
                      "animate-fadeIn opacity-100",
                      msg.role === "assistant"
                        ? "bg-primary-100/10 text-primary-200"
                        : "bg-blue-100/10 text-blue-400"
                    )}
                  >
                    <strong>
                      {msg.role === "assistant" ? "AI: " : "You: "}
                    </strong>
                    {msg.content}
                  </p>
                ))}
            </div>
          </details>
        </div>
      )}

      <div className="w-full flex justify-center items-center gap-4">
        {callStatus === "ACTIVE" && (
          <div className="flex flex-col items-center gap-3">
            {/* Auto Recording Toggle */}
            <div className="flex items-center gap-2 mb-2">
              <label className="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRecordingEnabled}
                  onChange={(e) => setAutoRecordingEnabled(e.target.checked)}
                  className="w-4 h-4 accent-primary-200"
                />
                Auto-record after AI speaks
              </label>
            </div>

            {/* Main Recording Button */}
            <button
              className={cn(
                "relative btn-call transition-all duration-300",
                isListening
                  ? "bg-red-500 hover:bg-red-600 animate-pulse scale-110"
                  : "bg-green-500 hover:bg-green-600",
                isSpeaking && "opacity-50 cursor-not-allowed"
              )}
              onClick={handleListen}
              disabled={isSpeaking}
            >
              <span className="btn-call-shadow" />
              <span className="btn-call-edge" />
              <span className="btn-call-front text-lg font-semibold">
                {isSpeaking
                  ? "🤖 AI Speaking..."
                  : isListening
                  ? "🔴 Recording..."
                  : "🎤 Start Answer"}
              </span>
            </button>

            {/* Status Messages */}
            {isListening && (
              <div className="text-center">
                <p className="text-sm text-blue-400 animate-pulse font-medium">
                  🎙️ Listening... (Auto-submit after 5 sec silence)
                </p>
                <p className="text-xs text-gray-400 mt-1">
                  Click the button above to stop manually
                </p>
              </div>
            )}
            {isSpeaking && (
              <div className="text-center">
                <p className="text-sm text-primary-200 animate-pulse font-medium">
                  🤖 AI is speaking, please wait...
                </p>
                {autoRecordingEnabled && (
                  <p className="text-xs text-gray-400 mt-1">
                    Recording will start automatically when AI finishes
                  </p>
                )}
              </div>
            )}
            {!isSpeaking && !isListening && autoRecordingEnabled && (
              <p className="text-xs text-gray-400 text-center">
                💡 Auto-recording is enabled. Mic will start automatically after
                AI speaks.
              </p>
            )}
          </div>
        )}
        {callStatus !== "ACTIVE" ? (
          <button className="relative btn-call" onClick={() => handleCall()}>
            <span className="btn-call-shadow" />
            <span className="btn-call-edge" />
            <span className="btn-call-front">Start Interview</span>
          </button>
        ) : (
          <button
            className="relative btn-disconnect"
            onClick={() => handleDisconnect()}
            disabled={isGeneratingFeedback}
          >
            <span className="btn-disconnect-shadow" />
            <span className="btn-disconnect-edge" />
            <span className="btn-disconnect-front">
              {isGeneratingFeedback
                ? "Generating Feedback..."
                : "End Interview"}
            </span>
          </button>
        )}
      </div>
    </>
  );
};

export default Agent;
