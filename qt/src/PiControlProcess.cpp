#include "PiControlProcess.h"

#include <QCoreApplication>
#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QJsonDocument>
#include <QJsonObject>
#include <QProcessEnvironment>
#include <QStandardPaths>
#include <QStringList>

#include "JsonLineParser.h"

#ifndef KISS_WORKER_PI_SIDECAR_SCRIPT
#define KISS_WORKER_PI_SIDECAR_SCRIPT "pi-control.mjs"
#endif

PiControlProcess::PiControlProcess(QObject *parent) : QObject(parent) {
  connect(&process_, &QProcess::readyReadStandardOutput, this,
          &PiControlProcess::handleStandardOutput);
  connect(&process_, &QProcess::errorOccurred, this,
          &PiControlProcess::handleProcessError);
  connect(&process_, qOverload<int, QProcess::ExitStatus>(&QProcess::finished),
          this, &PiControlProcess::handleProcessFinished);
}

PiControlProcess::~PiControlProcess() { stop(); }

bool PiControlProcess::start(const QString &piProgram, const QString &agentDir,
                             QString *error) {
  if (isRunning()) return true;

  const QString node = QStandardPaths::findExecutable(QStringLiteral("node"));
  const QString module = findPiModule(piProgram);
  const QString helper = helperPath();
  if (node.isEmpty()) {
    setError(error, QStringLiteral("Node.js is required for the Pi sidecar."));
    return false;
  }
  if (module.isEmpty()) {
    setError(error, QStringLiteral(
                         "The Pi Node SDK was not found. Install the Node Pi "
                         "package or set KISS_WORKER_PI_PROGRAM to its CLI."));
    return false;
  }
  if (!QFileInfo::exists(helper)) {
    setError(error, QStringLiteral("The Pi Node sidecar is unavailable."));
    return false;
  }
  if (agentDir.isEmpty() || !QFileInfo(agentDir).isAbsolute() ||
      !QFileInfo(agentDir).isDir()) {
    setError(error, QStringLiteral("Pi private configuration is unavailable."));
    return false;
  }

  parser_ = std::make_unique<JsonLineParser>(
      [this](const QJsonObject &object) { emit jsonObjectReceived(object); },
      [this](const QString &message) { emit parserError(message); });

  QProcessEnvironment environment;
  const QStringList inheritedNames = {
      QStringLiteral("PATH"),  QStringLiteral("LANG"),
      QStringLiteral("LC_ALL"), QStringLiteral("LC_CTYPE"),
      QStringLiteral("TMPDIR"), QStringLiteral("TERM"),
  };
  const QProcessEnvironment system = QProcessEnvironment::systemEnvironment();
  for (const QString &name : inheritedNames) {
    if (system.contains(name)) environment.insert(name, system.value(name));
  }
  environment.insert(QStringLiteral("KISS_WORKER_PI_MODULE"), module);
  environment.insert(QStringLiteral("KISS_WORKER_PI_AGENT_DIR"), agentDir);
  environment.insert(QStringLiteral("HOME"), agentDir);
  environment.insert(QStringLiteral("PI_CODING_AGENT_DIR"), agentDir);
  process_.setProgram(node);
  process_.setArguments({helper});
  process_.setWorkingDirectory(agentDir);
  process_.setProcessEnvironment(environment);
  process_.setProcessChannelMode(QProcess::SeparateChannels);
  process_.start();
  if (!process_.waitForStarted(3000)) {
    setError(error, QStringLiteral("Pi Node sidecar could not start."));
    return false;
  }
  return true;
}

bool PiControlProcess::send(const QJsonObject &command) {
  if (!isRunning()) return false;
  const QByteArray line =
      QJsonDocument(command).toJson(QJsonDocument::Compact) + '\n';
  return process_.write(line) == line.size() && process_.waitForBytesWritten(1000);
}

void PiControlProcess::stop() {
  if (!isRunning()) return;
  process_.closeWriteChannel();
  if (!process_.waitForFinished(1000)) {
    process_.terminate();
    if (!process_.waitForFinished(1000)) process_.kill();
  }
}

bool PiControlProcess::isRunning() const {
  return process_.state() != QProcess::NotRunning;
}

void PiControlProcess::handleStandardOutput() {
  if (parser_) parser_->feed(process_.readAllStandardOutput());
}

void PiControlProcess::handleProcessError(QProcess::ProcessError error) {
  Q_UNUSED(error);
  emit processError(QStringLiteral("Pi Node sidecar failed."));
}

void PiControlProcess::handleProcessFinished(int exitCode,
                                              QProcess::ExitStatus status) {
  if (parser_) parser_->finish();
  emit processFinished(exitCode, status);
}

QString PiControlProcess::findPiModule(const QString &piProgram) const {
  QStringList candidates;
  if (!piProgram.isEmpty()) candidates.append(piProgram);
  const QString pathPi = QStandardPaths::findExecutable(QStringLiteral("pi"));
  if (!pathPi.isEmpty() && !candidates.contains(pathPi)) candidates.append(pathPi);

  for (const QString &candidate : candidates) {
    QString current = QFileInfo(candidate).canonicalFilePath();
    if (current.isEmpty()) current = QFileInfo(candidate).absoluteFilePath();
    QDir directory(QFileInfo(current).absolutePath());
    for (int attempt = 0; attempt < 5; ++attempt) {
      QFile packageFile(directory.filePath(QStringLiteral("package.json")));
      if (packageFile.open(QIODevice::ReadOnly)) {
        const QJsonDocument document =
            QJsonDocument::fromJson(packageFile.readAll());
        if (document.isObject() &&
            document.object().value(QStringLiteral("name")).toString() ==
                QStringLiteral("@earendil-works/pi-coding-agent")) {
          const QString module =
              directory.filePath(QStringLiteral("dist/index.js"));
          if (QFileInfo(module).isFile()) {
            return QFileInfo(module).canonicalFilePath();
          }
        }
      }
      if (!directory.cdUp()) break;
    }
  }
  return {};
}

QString PiControlProcess::helperPath() const {
  const QString configured = qEnvironmentVariable("KISS_WORKER_PI_SIDECAR_SCRIPT");
  if (!configured.isEmpty()) return configured;
  const QString bundled = QDir(QCoreApplication::applicationDirPath())
                              .filePath(QStringLiteral("pi-control.mjs"));
  if (QFileInfo::exists(bundled)) return bundled;
  return QStringLiteral(KISS_WORKER_PI_SIDECAR_SCRIPT);
}

void PiControlProcess::setError(QString *error, const QString &message) const {
  if (error) *error = message;
}
