# Talking To A Wall Mobile 📱

Talking To A Wall Mobile is the mobile companion application to the **Talking To A Wall** Chrome extension. 

Rather than facilitating chat sessions with generative AI, this application acts as a **mental mirror**—modeled after the clean, calm aesthetics of Apple Health and Screen Time—to help users track, reflect, and notice how highly agreeable chatbots influence their cognitive independence.

---

## 🎨 Design Philosophy
* **Calm & Minimal**: High use of whitespace, focusing strictly on reflective content.
* **Large Typography**: Clean typographic hierarchy utilizing iOS system styles.
* **Frosted Cards**: Soft, translucent containers with thin borders.
* **No Gamification**: Pure tracking and statistics without neon streaks, game badges, or high-friction reward loops.

---

## 🏗 Tech Stack & Architecture
* **Framework**: Expo (React Native)
* **Language**: TypeScript
* **State & Metrics**: React Context + Custom Hooks
* **Local Persistence**: AsyncStorage (for offline data safety)
* **Networking**: Axios (for fetching daily quotes with offline fallbacks)
* **Navigation**: React Navigation (Bottom Tab Navigator)

---

## 📂 Code Structure
```
mobile/src/
  ├── components/   # FrostedCard, Typography variants, Button, QuoteCard, WeeklyChart
  ├── screens/      # Home, Guided Reflection, Insights, Learn, Settings
  ├── navigation/   # Bottom Tab Navigator
  ├── hooks/        # Theme manager, Reflection state manager (streaks, trends)
  ├── services/     # Quote fetch service (ZenQuotes REST client)
  ├── storage/      # Local AsyncStorage helper
  ├── types/        # TypeScript Interfaces
  └── constants/    # Theme definitions, reflection questions, cognitive biases library
```

---

## 📊 Core Features & Metrics

### 1. Daily Reflection Cards
An interactive, card-based question flow that helps you examine:
* **Validation Ratio**: How frequently the AI agreed with you or validated your viewpoint without offering alternative perspectives.
* **Challenge Ratio**: How often you were presented with opposing thoughts that expanded your original ideas.
* **Deference Ratio**: Tracking when you outsource critical decision-making to automated authority.
* **Closure Rates**: Highlighting when chats provide simplified certainty on complex, unresolved problems.

### 2. Conversation Trends & Warning Flags
Calculates active alerts to alert you when your interaction patterns drift, including:
* **Echo Chamber Alert**: The AI is reinforcing your emotional grievance loops.
* **Deference Loop**: Submitting critical judgments to automated drafts.
* **Certainty Trap**: Escaping the healthy ambiguity of ongoing life disputes.

### 3. Learn Library
Detailed guides on cognitive biases (Automation Bias, Confirmation Bias) and hand-crafted perspectives on reintroducing healthy digital friction into your life.

---

## 🚀 Running the Project

### Prerequisites
Make sure you have Node.js and npm installed on your machine.

### Installation
1. Navigate into the mobile directory:
   ```bash
   cd mobile
   ```
2. Install the node modules:
   ```bash
   npm install
   ```

### Execution
Start the Expo development server:
```bash
npm start
```
* **For iOS Simulator**: Press `i` in your terminal.
* **For Android Emulator**: Press `a` in your terminal.
* **For Physical Phone**: Open your camera (iOS) or the **Expo Go** app (Android) and scan the QR code displayed in the terminal.
