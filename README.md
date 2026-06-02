<div align="center">
  <img src="https://img.shields.io/badge/CodeMind-00FF88?style=for-the-badge&logo=react&logoColor=black" alt="CodeMind Logo" />
  <h1 align="center">CodeMind</h1>
  <p align="center">
    <strong>Understand, Navigate, and Generate Code with AI.</strong>
    <br />
    A completely local, AI-native developer tool powered by Ollama and ChromaDB.
  </p>
</div>

<hr />

## 🌟 Overview

CodeMind is a privacy-first, semantic local codebase Q&A agent. It deeply parses your repositories into logical syntax chunks using Tree-sitter, embeds them using local models, and stores them in ChromaDB. The result is a lightning-fast, highly accurate AI consultant that understands the exact structure of your codebase without ever sending your code to the cloud.

## ✨ Features

- **100% Local Processing**: Your code never leaves your machine. Powered entirely by local Ollama models.
- **Intelligent Semantic Search**: Uses `tree-sitter` for language-aware parsing, ensuring functions and classes are kept intact and symbols are accurately captured.
- **Premium UI/UX**: A dark-mode, hacker-themed React interface with smooth animations, sticky chat inputs, and code syntax highlighting.
- **Repository Management**: Ingest from local absolute paths or public GitHub URLs.
- **Interactive Context**: View extracted citations alongside your chat. Click citations to open a beautiful File Preview Drawer that smoothly scrolls directly to the relevant lines of code.
- **Chat Persistence**: Your chat sessions are stored locally and easily accessible from the history tab.

## 🛠️ Tech Stack

**Frontend:** React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Framer Motion, React Query.  
**Backend:** Python 3, FastAPI, ChromaDB, Tree-sitter.  
**AI / ML:** Ollama (`qwen2.5-coder:7b` for generation, `nomic-embed-text` for embeddings).

---

## 🚀 Getting Started

### 1. Prerequisites

Before installing, ensure you have the following installed on your machine:
- [Node.js](https://nodejs.org/) (v18+)
- [Python](https://www.python.org/) (v3.10+)
- [Ollama](https://ollama.ai/)

**Pull the required Ollama models:**
```bash
ollama run qwen2.5-coder:7b
ollama pull nomic-embed-text
```
*(Ensure the Ollama service is running in the background).*

### 2. Backend Setup

The FastAPI backend manages parsing, embeddings, and orchestration.

1. **Navigate to the backend directory:**
   ```bash
   cd backend
   ```

2. **Create and activate a virtual environment:**
   ```bash
   python -m venv venv
   
   # On Windows:
   venv\Scripts\activate
   
   # On macOS/Linux:
   source venv/bin/activate
   ```

3. **Install dependencies:**
   ```bash
   pip install -r requirements.txt
   ```

4. **Environment Configuration:**
   Create a `.env` file in the `backend` directory (or modify the existing one). You can use the following configuration:
   ```env
   # Ollama Configuration
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_LLM_MODEL=qwen2.5-coder:7b
   OLLAMA_EMBED_MODEL=nomic-embed-text
   
   # Storage Configuration (Relative to backend folder)
   CHROMA_PERSIST_DIR=./chroma_db
   CLONE_DIR=./cloned_repos
   ```

5. **Start the API Server:**
   ```bash
   uvicorn main:app --reload
   ```
   The backend will start at `http://localhost:8000`.

### 3. Frontend Setup

1. **Navigate to the frontend directory:**
   ```bash
   cd frontend
   ```

2. **Install node dependencies:**
   ```bash
   npm install
   ```

3. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` (or the provided local URL) in your browser.

---

## 📖 Usage Guide

1. **Check System Health:** When the frontend loads, check the top right header. Both `API` and `Ollama` should show as **Connected/Online**.
2. **Ingest a Repository:** In the left sidebar, toggle between **GitHub URL** or **Local Repository**. Enter the path (e.g., `D:\Projects\MyRepo` or `https://github.com/user/repo`) and click **Ingest**.
3. **Wait for Indexing:** A progress bar will display the chunking and embedding progress.
4. **Select Index:** Once completed, select your repository from the "Select Index" dropdown.
5. **Chat with your Code:** Use the center chat area to ask questions like *"Where is getAssetById implemented?"* or *"Explain how the authentication flow works."*
6. **Preview Code:** Click on any semantic reference card in the right Context Panel to view the raw source code.

## 🧠 Architecture Highlights
CodeMind significantly improves standard RAG performance by using **Abstract Syntax Trees (AST)**. Instead of blindly splitting code by line count, CodeMind understands where functions and classes begin and end, ensuring that context passed to the LLM is logically coherent. It also builds rich metadata strings embedding file paths and symbol names directly into the vector representation, resulting in near-perfect semantic recall for symbol-specific queries.

---

