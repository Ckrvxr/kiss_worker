#pragma once

#include <QJsonDocument>
#include <QString>

namespace KissWorkerJsonc {

bool parse(const QByteArray &source, QJsonDocument *document,
           QString *error = nullptr);
QByteArray toJsonc(const QJsonDocument &document);

}  // namespace KissWorkerJsonc
