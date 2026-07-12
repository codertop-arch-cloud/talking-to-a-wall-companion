# Talking to a Wall (Mono-Repo) 🧱

Welcome to **Talking to a Wall**—a dual-platform ecosystem designed to inspect, analyze, and counter how highly agreeable AI chatbot interactions shape human critical thinking.

This repository is split into two companion systems:
1. **Chrome Extension (Desktop Browser)**: Real-time, passive analysis of your ChatGPT/OpenAI chat traffic.
2. **Mobile App (iOS/Android companion)**: An active, calm reflection journal styled after Apple Health and Screen Time.

---

## 📂 Repository Layout

```
talking-to-a-wall/
  ├── manifest.json         # Chrome Extension configurations
  ├── content.js            # Content scripts intercepting chat nodes
  ├── background.js         # Extension service worker
  ├── sidebar.html & .js    # Extension UI displaying drift metrics
  └── mobile/               # Expo React Native mobile companion app
        ├── App.tsx         # Mobile app root
        ├── package.json    # Mobile app packages
        └── src/            # Mobile app screens, components, and state layers
```

---

## 1. Chrome Extension (Browser Interceptor) 🌐
The Chrome extension is a passive analytical layer that runs locally in your browser.

### Features:
* Intercepts messages on `chatgpt.com` and `chat.openai.com`.
* Measures **epistemic ratio inversion** (loss of ambiguity and doubts).
* Tracks **friction collapse** and emotional validation loops.
* Alerts you in the sidebar when interactions drift from open collaboration to deferring to AI authority.

---

## 2. Mobile Companion App (Reflective Journal) 📱
The Mobile app is an active journaling platform built with **Expo**, **React Native**, and **TypeScript**.

### Features:
* **Today's Reflection**: Daily guided cards asking reflective questions about how your chatbot chats altered your thinking today.
* **Insights**: Dashboard displaying your reflection streaks, weekly stacked validation vs. challenge charts, and active warnings.
* **Learn Library**: Educational profiles on cognitive biases (Automation Bias, Confirmation Bias) and articles on friction recovery.
* **Minimal Design**: Calming, system-native iOS-feeling layout with frosted cards and large typography.

For details on running, checking, and developing the mobile companion app, see the [mobile/README.md](file:///Users/aanshu1/Downloads/talking-to-a-wall-v2.21MOSTFINALHIT/mobile/README.md).
