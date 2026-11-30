"""
CodeAlpha Artificial Intelligence Internship - Task 2: FAQ Chatbot
Flask backend using NLTK/Python NLP preprocessing, Scikit-learn TF-IDF Vectorizer,
and Cosine Similarity to match user questions against an FAQ dataset.
"""

import contextlib
import io
import json
import os
import re
import string
import sys
from typing import Any

# Prevent Python and Flask's debug reloader from generating __pycache__ bytecode files
sys.dont_write_bytecode = True
os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")

import nltk
from flask import Flask, jsonify, render_template, request
from nltk.corpus import stopwords
from nltk.stem import WordNetLemmatizer
from nltk.tokenize import sent_tokenize, word_tokenize
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# Initialize Flask app
app = Flask(__name__)

# Base directory and dataset path
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FAQ_DATA_PATH = os.path.join(BASE_DIR, "faq_data.json")

# Minimum cosine similarity required to accept a match
SIMILARITY_THRESHOLD = 0.20

# Fallback English stopwords in case NLTK stopwords corpus is unavailable offline
DEFAULT_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "been", "by", "can", "do",
    "does", "for", "from", "how", "i", "in", "is", "it", "its", "me", "my",
    "of", "on", "or", "tell", "that", "the", "their", "them", "there", "these",
    "they", "this", "to", "us", "was", "we", "were", "what", "when", "where",
    "which", "who", "why", "will", "with", "you", "your",
}

# Extra conversational/framing words that should not trigger false FAQ matches
EXTRA_STOPWORDS = {
    "define", "difference", "explain", "give", "meaning", "please", "tell",
}

FALLBACK_RESPONSE = (
    "I'm the CodeAlpha Internship FAQ Assistant. I can help you with CodeAlpha, "
    "internship tasks, project submissions, certificates and internship guidelines. "
    "Please ask a related question."
)


def setup_nltk() -> tuple[set[str], WordNetLemmatizer | None]:
    """Ensure required NLTK resources are available, with safe fallbacks if offline."""
    resources = [
        ("tokenizers/punkt", "punkt"),
        ("tokenizers/punkt_tab", "punkt_tab"),
        ("corpora/stopwords", "stopwords"),
        ("corpora/wordnet", "wordnet"),
    ]
    for resource_path, package_name in resources:
        try:
            nltk.data.find(resource_path)
        except LookupError:
            try:
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    nltk.download(package_name, quiet=True)
            except Exception:
                # Offline or restricted environments fall back cleanly below
                pass

    try:
        stop_words = set(stopwords.words("english"))
    except LookupError:
        stop_words = set(DEFAULT_STOPWORDS)

    stop_words.update(EXTRA_STOPWORDS)

    try:
        lemmatizer = WordNetLemmatizer()
        # Test wordnet availability
        lemmatizer.lemmatize("testing")
    except LookupError:
        lemmatizer = None

    return stop_words, lemmatizer


STOP_WORDS, LEMMATIZER = setup_nltk()

# Preserve important CS/programming abbreviations during punctuation removal
TECH_TERM_REPLACEMENTS = {
    "c++": "cplusplus",
    "c#": "csharp",
    ".net": "dotnet",
    "node.js": "nodejs",
    "tf-idf": "tfidf",
    "object-oriented": "object oriented",
    "front-end": "frontend",
    "back-end": "backend",
}


def preprocess_text(text: str) -> str:
    """
    Preprocess text using NLP steps:
    1. Convert text to lowercase and normalize key technical terms.
    2. Tokenize text into sentences.
    3. Remove unnecessary punctuation.
    4. Tokenize sentences into words.
    5. Remove stopwords where appropriate.
    6. Normalize words via lemmatization (if available) and whitespace cleanup.
    """
    if not isinstance(text, str):
        return ""

    # 1. Lowercase and normalize whitespace
    normalized = text.lower().strip()
    for term, replacement in TECH_TERM_REPLACEMENTS.items():
        normalized = normalized.replace(term, replacement)

    # 2. Sentence tokenization (with regex fallback)
    try:
        sentences = sent_tokenize(normalized)
    except LookupError:
        sentences = re.split(r"[.!?]+", normalized)

    cleaned_tokens: list[str] = []
    punctuation_table = str.maketrans(string.punctuation, " " * len(string.punctuation))

    for sentence in sentences:
        # 3. Remove unnecessary punctuation
        no_punct = sentence.translate(punctuation_table)

        # 4. Word tokenization (with regex fallback)
        try:
            tokens = word_tokenize(no_punct)
        except LookupError:
            tokens = re.findall(r"\b[a-z0-9]+\b", no_punct)

        for token in tokens:
            token = re.sub(r"[^a-z0-9]", "", token)
            if not token:
                continue

            # 5. Remove stopwords
            if token in STOP_WORDS:
                continue

            # 6. Normalize word (lemmatize verb/noun forms when WordNet is available)
            if LEMMATIZER is not None:
                token = LEMMATIZER.lemmatize(token)

            cleaned_tokens.append(token)

    return " ".join(cleaned_tokens)


def load_faq_dataset(filepath: str) -> list[dict[str, Any]]:
    """Load and validate FAQ entries from a JSON file."""
    with open(filepath, "r", encoding="utf-8") as file:
        data = json.load(file)

    if not isinstance(data, list) or not data:
        raise ValueError("FAQ dataset must be a non-empty JSON list.")

    for index, item in enumerate(data):
        if "question" not in item or "answer" not in item:
            raise ValueError(f"FAQ item at index {index} must contain 'question' and 'answer'.")

    return data


# Load FAQ dataset and build TF-IDF index at startup
FAQ_ITEMS = load_faq_dataset(FAQ_DATA_PATH)
PROCESSED_FAQ_QUESTIONS = [preprocess_text(item["question"]) for item in FAQ_ITEMS]

# Allow single-character tokens like "c" in "What is C programming?"
TFIDF_VECTORIZER = TfidfVectorizer(ngram_range=(1, 2), token_pattern=r"(?u)\b\w+\b")
FAQ_TFIDF_MATRIX = TFIDF_VECTORIZER.fit_transform(PROCESSED_FAQ_QUESTIONS)


def get_best_faq_match(user_question: str, threshold: float = SIMILARITY_THRESHOLD) -> dict[str, Any]:
    """
    Compare a user's question against stored FAQ questions using TF-IDF
    and Cosine Similarity, returning the best match above the threshold.
    """
    processed_query = preprocess_text(user_question)
    if not processed_query:
        return {
            "matched": False,
            "reply": FALLBACK_RESPONSE,
            "matched_question": None,
            "category": None,
            "confidence": 0.0,
        }

    query_vector = TFIDF_VECTORIZER.transform([processed_query])
    similarities = cosine_similarity(query_vector, FAQ_TFIDF_MATRIX).flatten()

    best_index = int(similarities.argmax())
    best_score = float(similarities[best_index])

    if best_score < threshold:
        return {
            "matched": False,
            "reply": FALLBACK_RESPONSE,
            "matched_question": None,
            "category": None,
            "confidence": round(best_score, 4),
        }

    matched_faq = FAQ_ITEMS[best_index]
    return {
        "matched": True,
        "reply": matched_faq["answer"],
        "matched_question": matched_faq["question"],
        "category": matched_faq.get("category", "General"),
        "confidence": round(best_score, 4),
    }


def get_suggested_questions() -> list[str]:
    """Select a balanced list of suggested FAQ questions across categories."""
    suggested_indices = [10, 15, 38, 20, 40, 42, 34, 44]
    suggestions = []
    for idx in suggested_indices:
        if idx < len(FAQ_ITEMS):
            suggestions.append(FAQ_ITEMS[idx]["question"])
    return suggestions


@app.route("/", methods=["GET"])
def home():
    """Render the chatbot homepage."""
    categories = sorted({item.get("category", "General") for item in FAQ_ITEMS})
    return render_template(
        "index.html",
        suggested_questions=get_suggested_questions(),
        total_faqs=len(FAQ_ITEMS),
        faqs=FAQ_ITEMS,
        categories=categories,
    )


@app.route("/chat", methods=["POST"])
def chat():
    """Handle incoming chat messages and return the matched FAQ answer as JSON."""
    if not request.is_json:
        return jsonify({"error": "Request must be valid JSON."}), 400

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Invalid JSON payload."}), 400

    user_message = data.get("message")
    if not isinstance(user_message, str) or not user_message.strip():
        return jsonify({"error": "Please enter a valid non-empty question."}), 400

    try:
        result = get_best_faq_match(user_message.strip())
        return jsonify(result), 200
    except Exception as exc:
        app.logger.exception("Error processing chat message: %s", exc)
        return jsonify({"error": "An internal error occurred while processing your question."}), 500


@app.errorhandler(404)
def not_found(_error):
    """Handle unknown routes cleanly."""
    if request.path.startswith("/chat"):
        return jsonify({"error": "Requested endpoint was not found."}), 404
    categories = sorted({item.get("category", "General") for item in FAQ_ITEMS})
    return render_template(
        "index.html",
        suggested_questions=get_suggested_questions(),
        total_faqs=len(FAQ_ITEMS),
        faqs=FAQ_ITEMS,
        categories=categories,
    ), 404


@app.errorhandler(500)
def internal_server_error(_error):
    """Handle unexpected server errors cleanly."""
    if request.path.startswith("/chat"):
        return jsonify({"error": "An internal server error occurred."}), 500
    return "Internal Server Error", 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
