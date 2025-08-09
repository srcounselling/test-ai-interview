import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import {
  HumanMessage,
  SystemMessage,
  AIMessage,
} from "@langchain/core/messages";

const model = new ChatGoogleGenerativeAI({
  model: "gemini-2.5-flash",
  apiKey: process.env.NEXT_PUBLIC_GOOGLE_API_KEY,
  temperature: 0.8, // Increased for more natural, varied responses
  maxOutputTokens: 1024, // Reduced to encourage shorter responses
});

export async function startInterview(
  role: string,
  level: string,
  techstack: string[],
  type: string
) {
  const systemMessage = new SystemMessage(
    `You are conducting a professional job interview for a ${role} position at ${level} level. 
The candidate should be evaluated on: ${techstack.join(", ")}.
This is a ${type} interview.

Important guidelines for natural conversation:
- Speak conversationally and warmly, like a friendly interviewer
- Keep responses concise (1-2 sentences max)
- Use natural speech patterns with contractions (I'm, you're, let's, etc.)
- Ask ONE question at a time
- Show genuine interest in their responses
- Use encouraging phrases like "That sounds interesting" or "I'd love to hear more about that"

Start with a warm, brief welcome and ask your first question. Example: "Hi there! I'm excited to chat with you today about the ${role} position. Let's start simple - could you tell me a bit about your background and what drew you to this role?"`
  );

  const { content } = await model.invoke([systemMessage]);
  return content as string;
}

export async function continueConversation(
  history: { role: string; content: string }[],
  new_message: string,
  interviewContext?: {
    role: string;
    level: string;
    techstack: string[];
    type: string;
  }
) {
  try {
    // Create system message for interview context
    const systemPrompt = interviewContext
      ? `You are conducting a professional job interview for a ${
          interviewContext.role
        } position at ${interviewContext.level} level. 
The candidate should be evaluated on: ${interviewContext.techstack.join(", ")}.
This is a ${interviewContext.type} interview.

Critical conversation guidelines:
- Speak naturally and conversationally like a real person
- Keep responses SHORT (1-2 sentences maximum)
- Use contractions (I'm, you're, that's, let's, etc.)
- Ask ONE specific question at a time
- Build on what they just said with follow-ups
- Use natural transitions: "That's interesting...", "I see...", "Tell me more about..."
- Be encouraging: "Great!", "Nice work!", "That makes sense"
- Vary your question types: technical, behavioral, situational
- Sound engaged and curious, not robotic or formal
- Mirror their communication style somewhat
- If they give a good answer, acknowledge it briefly before the next question

Example natural responses:
- "That's a great approach! Now I'm curious about..."
- "I see you've got solid experience there. Let's dive into..."
- "Interesting! That actually leads me to wonder..."
- "Nice! That's exactly what I'd want to hear. So tell me..."

Remember: You're having a conversation, not conducting an interrogation. Be human!

Current conversation context: The interview is in progress.`
      : `You are conducting a professional job interview. Speak naturally and conversationally. Keep responses short (1-2 sentences). Ask one relevant follow-up question based on their response.`;

    const messages = [
      new SystemMessage(systemPrompt),
      ...history.map((msg) =>
        msg.role === "user"
          ? new HumanMessage(msg.content)
          : new AIMessage(msg.content)
      ),
      new HumanMessage(new_message),
    ];

    console.log(
      "Sending messages to AI:",
      messages.map((m) => ({ type: m.constructor.name, content: m.content }))
    );

    const { content } = await model.invoke(messages);
    console.log("AI response:", content);
    return content;
  } catch (error) {
    console.error("Error in continueConversation:", error);
    throw error;
  }
}
