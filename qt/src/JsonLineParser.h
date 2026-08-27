#pragma once

#include <functional>

#include <QByteArray>
#include <QJsonObject>
#include <QString>

class JsonLineParser {
 public:
  using ObjectHandler = std::function<void(const QJsonObject &)>;
  using ErrorHandler = std::function<void(const QString &)>;

  JsonLineParser(ObjectHandler onObject, ErrorHandler onError,
                 qsizetype maxLineBytes = 1024 * 1024);

  void feed(const QByteArray &chunk);
  void finish();

 private:
  void processLine(const QByteArray &line);

  QByteArray buffer_;
  ObjectHandler onObject_;
  ErrorHandler onError_;
  qsizetype maxLineBytes_;
};
