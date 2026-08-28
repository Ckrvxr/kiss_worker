#pragma once

#include <memory>

#include <QJsonObject>
#include <QObject>
#include <QProcess>

class JsonLineParser;

class PiControlProcess : public QObject {
  Q_OBJECT

 public:
  explicit PiControlProcess(QObject *parent = nullptr);
  ~PiControlProcess() override;

  bool start(const QString &piProgram, const QString &agentDir,
             QString *error = nullptr);
  bool send(const QJsonObject &command);
  void stop();
  bool isRunning() const;

 signals:
  void jsonObjectReceived(const QJsonObject &object);
  void parserError(const QString &message);
  void processError(const QString &message);
  void processFinished(int exitCode, QProcess::ExitStatus status);

 private slots:
  void handleStandardOutput();
  void handleProcessError(QProcess::ProcessError error);
  void handleProcessFinished(int exitCode, QProcess::ExitStatus status);

 private:
  QString findPiModule(const QString &piProgram) const;
  QString helperPath() const;
  void setError(QString *error, const QString &message) const;

  QProcess process_;
  std::unique_ptr<JsonLineParser> parser_;
};
