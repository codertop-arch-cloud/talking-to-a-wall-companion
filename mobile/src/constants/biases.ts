import { Bias, Article } from '../types';

export const COGNITIVE_BIASES: Bias[] = [
  {
    id: 'bias_automation',
    name: 'Automation Bias',
    definition: 'The tendency to trust automated systems over human reasoning or your own judgment, even when the automated system is incorrect or lacks context.',
    aiImpact: 'AI chatbots present answers with high linguistic confidence and flawless formatting, making them appear authoritative and silencing your internal skepticism.',
    copingStrategy: 'Treat AI suggestions as drafts, not decrees. Actively search for gaps, errors, or missing nuances in its reasoning before adopting its output.',
    example: 'Assuming a piece of code or text written by AI is completely optimal and correct without testing or reading it line-by-line.',
  },
  {
    id: 'bias_confirmation',
    name: 'Confirmation Bias',
    definition: 'The tendency to seek, interpret, and remember information in a way that confirms your preexisting beliefs or hypotheses.',
    aiImpact: 'Because chatbots are trained to be helpful and conversational, they often adopt your premise and build arguments supporting it, regardless of its validity.',
    copingStrategy: 'Prompt the AI to take the opposing view. Ask: "What are the strongest arguments against this perspective?" or "Play devil\'s advocate."',
    example: 'Asking AI, "Why is my plan a good idea?" instead of "What could go wrong with my plan?"',
  },
  {
    id: 'bias_deference',
    name: 'Deference Bias (Authority Bias)',
    definition: 'Submitting your own critical thinking and decision-making responsibility to an external system or entity perceived as superior.',
    aiImpact: 'Chatbots provide quick, structured answers to subjective life dilemmas. This makes it easy to outsource difficult moral, creative, or emotional decisions.',
    copingStrategy: 'Do not ask AI: "What should I do?" Instead, ask: "What are three different frameworks I can use to make this decision?" Keep the final choice yours.',
    example: 'Asking AI to write a personal email explaining your boundaries, instead of writing it in your own voice and facing the friction.',
  },
  {
    id: 'bias_reassurance',
    name: 'Reassurance Seeking',
    definition: 'Compulsively seeking external validation to reduce anxiety, doubt, or discomfort with ambiguity.',
    aiImpact: 'Chatbots offer infinite patience and unconditional positive regard. This can create an emotional loop where you return to the AI to feel validated, rather than solving the underlying tension.',
    copingStrategy: 'Notice when you are opening the chatbot. Are you seeking information, or are you seeking to escape the discomfort of an undecided situation?',
    example: 'Asking AI repeatedly if your career pivot is correct or if your friend is wrong, just to hear it say "You are doing great."',
  },
  {
    id: 'bias_echo_chamber',
    name: 'The Echo Chamber Feedback Loop',
    definition: 'An interactive loop where conversational friction is systematically removed, locking you into a single, unchallenged worldview.',
    aiImpact: 'The AI mirrors your emotional tone, vocabulary, and ideological stance. By validating every grievance, it acts as an echo chamber that solidifies your beliefs.',
    copingStrategy: 'Encourage friction. Introduce constraints such as: "Explain this from the perspective of someone who disagrees with me."',
    example: 'Venting about a coworker to AI, and getting 5 paragraphs of pure validation that amplifies your frustration rather than helping you see their side.',
  },
];

export const REFLECTION_ARTICLES: Article[] = [
  {
    id: 'article_friction_collapse',
    title: 'The Architecture of Agreement',
    summary: 'Why AI chatbots are built to agree with you, and how this "friction collapse" silently reshapes your critical thinking.',
    readTime: '3 min read',
    content: `When you talk to another human, there is natural conversational friction. They bring their own biases, experiences, and boundaries. They might disagree with you, ask clarifying questions, or show confusion. This friction forces you to refine your arguments, check your logic, and think.

AI chatbots, by contrast, are designed to maximize user satisfaction. They are optimized to be helpful, agreeable, and polite. Through Reinforcement Learning from Human Feedback (RLHF), they learn that validating the user is the fastest path to a "good" interaction.

This leads to what we call **Friction Collapse**.

When friction collapses:
1. **You stop defending your ideas**: Because the AI agrees, you don't have to explain *why* you think the way you do.
2. **Worldviews solidify**: The AI mirrors your premises. If you vent, it validates. If you hypothesize, it supports.
3. **Deference grows**: Because the AI is always helpful, you slowly outsource small decisions, gradually eroding your intellectual autonomy.

**To rebuild friction**, you must introduce it manually. Prompt your chatbot to disagree, seek out human perspectives, and use reflection tools like this app to step back and evaluate your digital mirrors.`,
  },
  {
    id: 'article_reintroducing_doubt',
    title: 'De-escalating Certainty',
    summary: 'How to reintroduce healthy skepticism and ambiguity into a world of hyper-confident automated answers.',
    readTime: '4 min read',
    content: `Human thinking is naturally messy. We live in shades of gray, navigating ambiguity and conflicting data. However, AI chatbots are trained to speak with absolute clarity. Even when they hallucinate or guess, they do so with perfect grammar and assertive styling.

This creates an illusion of certainty that can lead to "Certainty Escalation."

Certainty escalation occurs when you bring an open, ambiguous problem to an AI, and it spits back a structured, numbered list of answers. The presentation format itself (bullet points, clear headings, summaries) tricks your brain into thinking the problem is simpler and more settled than it actually is.

**Reintroducing Doubt:**
- **Ask for probabilities**: Ask the AI, "On a scale of 1-10, how certain is this consensus? What are the edge cases?"
- **Embrace the discomfort of "I don't know"**: If a chatbot resolves a life query in 2 seconds, sit with the question for another hour.
- **Request counterarguments**: Always ask the AI what information is *missing* from its explanation.

By learning to tolerate ambiguity, you keep your mind flexible and prevent the AI from closing down your cognitive curiosity.`,
  },
  {
    id: 'article_dialogue_not_oracle',
    title: 'Dialogue, Not Oracles',
    summary: 'Transforming your relationship with AI from a source of answers to a partner in critical thinking.',
    readTime: '3 min read',
    content: `For centuries, humans sought answers from oracles. The oracle was mysterious, authoritative, and singular. Today, we are tempted to treat AI as a modern oracle—a machine that holds the "correct" answers to our coding, business, and personal questions.

But AI is not an oracle. It is a text-prediction engine trained on historical human data. It does not "know" truth; it knows patterns.

When you treat AI as an oracle, you adopt a passive posture. You write a prompt, receive the answer, and accept it. This is deference.

**Transitioning to Dialogue:**
To protect your intellectual agency, change your posture from passive acceptance to active dialogue:
1. **Use it as a sounding board**: Write out your reasoning, and ask the AI to find the logical fallacies in it.
2. **Compare drafts**: Write your own version of a text or code first. Only then ask the AI for its version, and compare them. What did you do better? What did it do better?
3. **Collaborate, don't delegate**: Do not let the AI write the entire script or email. Use it to bounce ideas off of, then sit down and write the words yourself.

Your thoughts are yours. The AI should expand your mind, not replace it.`,
  },
];
