#pragma once

#include <QObject>
#include <QProcess>
#include <QString>
#include <QUrl>

class NodeProcessManager : public QObject {
  Q_OBJECT

 public:
  explicit NodeProcessManager(QString nodeProgram, QString serverScript,
                              QObject *parent = nullptr);
  ~NodeProcessManager() override;

  bool start();
  void stop(int timeoutMs = 5000);

  bool isRunning() const;
  bool isReady() const;
  QString bootstrapToken() const;
  QUrl serverUrl() const;
  QString serverInstanceId() const;

 signals:
  void ready(const QUrl &url, const QString &token);
  void errorOccurred(const QString &message);
  void processExited(int exitCode, QProcess::ExitStatus exitStatus);

 private slots:
  void handleReadyReadStandardOutput();
  void handleReadyReadStandardError();
  void handleProcessFinished(int exitCode, QProcess::ExitStatus exitStatus);
  void handleProcessError(QProcess::ProcessError error);

 private:
  void parseLine(const QByteArray &line);

  QString m_nodeProgram;
  QString m_serverScript;
  QProcess *m_process;
  QByteArray m_stdoutBuffer;
  QString m_bootstrapToken;
  QString m_serverInstanceId;
  QUrl m_serverUrl;
  bool m_isReady = false;
  bool m_stopping = false;
};
