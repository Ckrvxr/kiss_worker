#include "Jsonc.h"

#include <QJsonParseError>

namespace {

QByteArray removeComments(const QByteArray &source, bool *valid) {
  enum class State { Normal, String, LineComment, BlockComment };

  if (valid) *valid = true;
  QByteArray result;
  result.reserve(source.size());
  State state = State::Normal;
  bool escaped = false;

  for (int index = 0; index < source.size(); ++index) {
    const char character = source.at(index);
    const char next = index + 1 < source.size() ? source.at(index + 1) : '\0';

    if (state == State::Normal) {
      if (character == '"') {
        state = State::String;
        result.append(character);
      } else if (character == '/' && next == '/') {
        state = State::LineComment;
        result.append(' ');
        ++index;
      } else if (character == '/' && next == '*') {
        state = State::BlockComment;
        result.append(' ');
        ++index;
      } else {
        result.append(character);
      }
      continue;
    }

    if (state == State::String) {
      result.append(character);
      if (escaped) {
        escaped = false;
      } else if (character == '\\') {
        escaped = true;
      } else if (character == '"') {
        state = State::Normal;
      }
      continue;
    }

    if (state == State::LineComment) {
      if (character == '\n' || character == '\r') {
        state = State::Normal;
        result.append(character);
      } else {
        result.append(' ');
      }
      continue;
    }

    if (character == '\n' || character == '\r') result.append(character);
    if (character == '*' && next == '/') {
      result.append(' ');
      ++index;
      state = State::Normal;
    } else if (character != '\n' && character != '\r') {
      result.append(' ');
    }
  }

  if (state == State::BlockComment && valid) *valid = false;
  return result;
}

QByteArray removeTrailingCommas(const QByteArray &source) {
  QByteArray result;
  result.reserve(source.size());
  bool inString = false;
  bool escaped = false;

  for (int index = 0; index < source.size(); ++index) {
    const char character = source.at(index);
    if (inString) {
      result.append(character);
      if (escaped) {
        escaped = false;
      } else if (character == '\\') {
        escaped = true;
      } else if (character == '"') {
        inString = false;
      }
      continue;
    }

    if (character == '"') {
      inString = true;
      result.append(character);
      continue;
    }

    if (character != ',') {
      result.append(character);
      continue;
    }

    int nextIndex = index + 1;
    while (nextIndex < source.size() &&
           QByteArray(" \t\n\r").contains(source.at(nextIndex))) {
      ++nextIndex;
    }
    if (nextIndex < source.size() &&
        (source.at(nextIndex) == ']' || source.at(nextIndex) == '}')) {
      continue;
    }
    result.append(character);
  }

  return result;
}

}  // namespace

namespace KissWorkerJsonc {

bool parse(const QByteArray &source, QJsonDocument *document, QString *error) {
  if (error) error->clear();
  if (!document) {
    if (error) *error = QStringLiteral("JSONC output is required.");
    return false;
  }

  bool commentsValid = true;
  const QByteArray withoutComments = removeComments(source, &commentsValid);
  if (!commentsValid) {
    if (error) *error = QStringLiteral("Unterminated JSONC block comment.");
    return false;
  }

  QJsonParseError parseError;
  *document = QJsonDocument::fromJson(
      removeTrailingCommas(withoutComments), &parseError);
  if (parseError.error != QJsonParseError::NoError) {
    if (error) *error = parseError.errorString();
    return false;
  }
  return true;
}

QByteArray toJsonc(const QJsonDocument &document) {
  return QByteArray("// Kiss Worker JSONC\n") +
         document.toJson(QJsonDocument::Indented);
}

}  // namespace KissWorkerJsonc
