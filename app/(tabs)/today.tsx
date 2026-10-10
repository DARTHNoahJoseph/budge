import { Empty, Screen } from '../../src/ui';
import { S } from '../../src/strings';

export default function Today() {
  return (
    <Screen title={S.todayTitle}>
      <Empty title={S.todayEmptyTitle} body={S.todayEmptyBody} />
    </Screen>
  );
}
