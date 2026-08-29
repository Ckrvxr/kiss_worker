#pragma once

#include <QJSValue>
#include <QObject>
#include <QString>
#include <QWidget>

class NativeShell : public QObject {
  Q_OBJECT
  Q_PROPERTY(QString bootstrapToken READ getBootstrapToken WRITE setBootstrapToken NOTIFY bootstrapTokenChanged)

 public:
  explicit NativeShell(QString bootstrapToken, QWidget *parentWindow = nullptr,
                       QObject *parent = nullptr);

  void setBootstrapToken(const QString &token);

 public slots:
  QString getBootstrapToken() const;
  void pickProjectDirectory(QJSValue callback);
  void minimizeWindow();
  void hideWindow();
  void quitApp();

 signals:
  void bootstrapTokenChanged(const QString &token);
  void quitRequested();

 private:
  QString m_bootstrapToken;
  QWidget *m_parentWindow;
};
