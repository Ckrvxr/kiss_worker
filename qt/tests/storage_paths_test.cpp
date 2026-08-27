#include <QtTest/QtTest>

#include "StoragePaths.h"

class StoragePathsTest : public QObject {
  Q_OBJECT

 private slots:
  void resolvesConfigurationRootUnderUserHome();
  void resolvesDataRootUnderUserHome();
};

void StoragePathsTest::resolvesConfigurationRootUnderUserHome() {
  QCOMPARE(KissWorkerStorage::configurationRoot("/Users/tester"),
           QString("/Users/tester/.config/kiss_worker_beta"));
}

void StoragePathsTest::resolvesDataRootUnderUserHome() {
  QCOMPARE(KissWorkerStorage::dataRoot("/Users/tester"),
           QString("/Users/tester/.local/share/kiss_worker_beta"));
}

QTEST_MAIN(StoragePathsTest)
#include "storage_paths_test.moc"
