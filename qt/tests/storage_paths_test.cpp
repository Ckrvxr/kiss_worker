#include <QtTest/QtTest>

#include <QDir>
#include <QFile>
#include <QJsonDocument>
#include <QTemporaryDir>

#include "Jsonc.h"
#include "StoragePaths.h"

class StoragePathsTest : public QObject {
  Q_OBJECT

 private slots:
  void resolvesSeparatedRootsUnderUserHome();
  void migratesLegacyStorageWithoutDeletingSource();
};

void StoragePathsTest::resolvesSeparatedRootsUnderUserHome() {
  const KissWorkerStorage::StorageRoots roots =
      KissWorkerStorage::roots("/Users/tester");

  QCOMPARE(roots.uiConfigurationRoot,
           QString("/Users/tester/.config/kiss_worker_beta/ui"));
  QCOMPARE(roots.uiDataRoot,
           QString("/Users/tester/.local/share/kiss_worker_beta/ui"));
  QCOMPARE(roots.piConfigurationRoot,
           QString("/Users/tester/.config/kiss_worker_beta/pi"));
  QCOMPARE(roots.piDataRoot,
           QString("/Users/tester/.local/share/kiss_worker_beta/pi"));
}

void StoragePathsTest::migratesLegacyStorageWithoutDeletingSource() {
  QTemporaryDir home;
  QVERIFY(home.isValid());

  const QString legacyConfig =
      QDir(home.path()).filePath(".config/kiss_worker_beta");
  const QString legacyData =
      QDir(home.path()).filePath(".local/share/kiss_worker_beta");
  QVERIFY(QDir().mkpath(legacyConfig));
  QVERIFY(QDir().mkpath(legacyData));

  QFile models(QDir(legacyConfig).filePath("models.json"));
  QVERIFY(models.open(QIODevice::WriteOnly));
  QVERIFY(models.write("{\"providers\":{}}") > 0);
  models.close();

  QFile sessions(QDir(legacyData).filePath("tasks.json"));
  QVERIFY(sessions.open(QIODevice::WriteOnly));
  QVERIFY(sessions.write("{\"version\":1,\"sessions\":[]}") > 0);
  sessions.close();

  QFile piSession(QDir(legacyData).filePath("legacy-session.jsonl"));
  QVERIFY(piSession.open(QIODevice::WriteOnly));
  QVERIFY(piSession.write("legacy pi session\n") > 0);
  piSession.close();

  const KissWorkerStorage::StorageRoots roots =
      KissWorkerStorage::roots(home.path());
  QString error;
  QVERIFY2(KissWorkerStorage::migrateLegacyStorage(home.path(), roots, &error),
           qPrintable(error));

  QVERIFY(QFileInfo(QDir(roots.piConfigurationRoot).filePath("models.json"))
              .isFile());
  const QString migratedIndex =
      QDir(roots.uiDataRoot).filePath("tasks.jsonc");
  QVERIFY(QFileInfo(migratedIndex).isFile());
  QVERIFY(QFileInfo(QDir(roots.piDataRoot).filePath("legacy-session.jsonl"))
              .isFile());
  QVERIFY(QFileInfo(QDir(legacyData).filePath("tasks.json")).isFile());
  QVERIFY(QFileInfo(QDir(legacyData).filePath("tasks.json.bak")).isFile());

  QFile migratedFile(migratedIndex);
  QVERIFY(migratedFile.open(QIODevice::ReadOnly));
  QJsonDocument document;
  QVERIFY2(KissWorkerJsonc::parse(migratedFile.readAll(), &document, &error),
           qPrintable(error));
  QCOMPARE(document.object().value("version").toInt(), 1);
}

QTEST_MAIN(StoragePathsTest)
#include "storage_paths_test.moc"
