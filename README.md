# Claude Chat Timeline

A small Chrome extension that adds a clickable timeline of your questions to claude.ai chats, so you can jump back to any earlier message without scrolling.

## Features

- Numbered list of every message you sent in the current chat
- Click an entry to scroll to that message (it flashes briefly)
- Filter box to search your questions
- Hide/show toggle that remembers your choice
- Light and dark mode
- Runs entirely in your browser: no data is collected or sent anywhere

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select this folder.
5. Open or refresh a chat on claude.ai.

## Notes

- Works on claude.ai in Chrome (and other Chromium browsers), not in the Claude desktop or mobile apps.
- It finds your messages using claude.ai's current page structure. If the site changes and the panel shows "No messages found yet," the selectors in `content.js` may need updating.
