#include <QSignalSpy>
#include <QStandardPaths>
#include <QTest>

#include "NodeProcessManager.h"

class NodeProcessManagerTest : public QObject {
  Q_OBJECT

 private slots:
  void testLifecycle() {
    const QString nodeProgram = QStandardPaths::findExecutable(QStringLiteral("node"));
    QVERIFY(!nodeProgram.isEmpty());

    const QString script = QStringLiteral(KISS_WORKER_TEST_FAKE_NODE_SERVER);
    NodeProcessManager manager(nodeProgram, script);

    QSignalSpy readySpy(&manager, &NodeProcessManager::ready);

    QVERIFY(manager.start());
    QVERIFY(readySpy.wait(5000));
    QCOMPARE(readySpy.count(), 1);

    const QList<QVariant> arguments = readySpy.takeFirst();
    const QUrl url = arguments.at(0).toUrl();
    const QString token = arguments.at(1).toString();

    QCOMPARE(url.toString(), QStringLiteral("http://127.0.0.1:9999"));
    QCOMPARE(token, QStringLiteral("test-bootstrap-token"));
    QCOMPARE(manager.bootstrapToken(), QStringLiteral("test-bootstrap-token"));
    QCOMPARE(manager.serverInstanceId(), QStringLiteral("inst-1"));
    QVERIFY(manager.isReady());

    manager.stop(2000);
    QVERIFY(!manager.isRunning());
  }
};

QTEST_MAIN(NodeProcessManagerTest)
#include "node_process_manager_test.moc"
