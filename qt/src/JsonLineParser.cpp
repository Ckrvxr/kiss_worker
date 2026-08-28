#include "JsonLineParser.h"

#include <QJsonDocument>
#include <QJsonParseError>

JsonLineParser::JsonLineParser(ObjectHandler onObject, ErrorHandler onError,
                               qsizetype maxLineBytes)
    : onObject_(std::move(onObject)),
      onError_(std::move(onError)),
      maxLineBytes_(maxLineBytes) {}

void JsonLineParser::feed(const QByteArray &chunk) {
  buffer_.append(chunk);

  while (true) {
    const qsizetype newline = buffer_.indexOf('\n');
    if (newline < 0) break;

    QByteArray line = buffer_.left(newline);
    buffer_.remove(0, newline + 1);
    if (line.endsWith('\r')) line.chop(1);
    if (line.size() > maxLineBytes_) {
      if (onError_) onError_(QStringLiteral("JSONL line exceeds size limit"));
    } else {
      processLine(line);
    }
  }

  if (buffer_.size() > maxLineBytes_) {
    buffer_.clear();
    if (onError_) onError_(QStringLiteral("JSONL line exceeds size limit"));
  }
}

void JsonLineParser::finish() {
  if (!buffer_.isEmpty()) {
    if (buffer_.size() > maxLineBytes_) {
      if (onError_) onError_(QStringLiteral("JSONL line exceeds size limit"));
    } else {
      processLine(buffer_);
    }
    buffer_.clear();
  }
}

void JsonLineParser::processLine(const QByteArray &line) {
  if (line.trimmed().isEmpty()) return;

  QJsonParseError parseError;
  const QJsonDocument document =
      QJsonDocument::fromJson(line, &parseError);
  if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
    if (onError_) {
      onError_(QStringLiteral("Invalid Pi sidecar JSONL object: %1")
                   .arg(parseError.errorString()));
    }
    return;
  }

  if (onObject_) onObject_(document.object());
}
