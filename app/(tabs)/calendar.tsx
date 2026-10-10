import { Empty, Screen } from '../../src/ui';
import { S } from '../../src/strings';

export default function Calendar() {
  return (
    <Screen title={S.calendarTitle}>
      <Empty title={S.calendarEmptyTitle} body={S.calendarEmptyBody} />
    </Screen>
  );
}
