import type { Kysely } from "kysely";
import type { Database } from "../src/database.ts";

// 실행하지 않고 tsc만 본다(T277-358). DB가 적는 열을 앱이 넣거나 고치는 코드는 타입 검사에서 떨어져야 한다.
// 생성 타입에서 막음이 풀리면 @ts-expect-error가 쓸모없어져 TS2578로 실패한다.
export function dbOwnedColumns(db: Kysely<Database>) {
  const row = { seller_id: "", batch_id: "", order_item_id: "", reason: "재조회 실패", checked_at: new Date() } as const, at = new Date();
  const insert = () => db.insertInto("po_exclusions"), update = () => db.updateTable("po_exclusions");
  return [
    insert().values(row), insert().values({ ...row, override_by: "", override_at: at }), update().set({ reason: "매칭 필요", override_by: null, override_at: null }),
    db.selectFrom("po_exclusions").select(["last_override_by", "last_override_at", "write_transaction_id", "template_transaction_id"]),
    // @ts-expect-error 되살린 사람은 DB만 넣는다.
    insert().values({ ...row, last_override_by: "" }),
    // @ts-expect-error 되살린 시각은 DB만 넣는다.
    insert().values({ ...row, last_override_at: at }),
    // @ts-expect-error 쓴 transaction 번호는 DB만 넣는다.
    insert().values({ ...row, write_transaction_id: "1" }),
    // @ts-expect-error 같은 방법을 쓰던 열.
    insert().values({ ...row, template_transaction_id: "1" }),
    // @ts-expect-error 되살린 사람은 앱이 고치지 않는다.
    update().set({ last_override_by: "" }),
    // @ts-expect-error 비우는 것도 같다.
    update().set({ last_override_by: null }),
    // @ts-expect-error 되살린 시각은 앱이 고치지 않는다.
    update().set({ last_override_at: at }),
    // @ts-expect-error 비우는 것도 같다.
    update().set({ last_override_at: null }),
    // @ts-expect-error 쓴 transaction 번호는 앱이 고치지 않는다.
    update().set({ write_transaction_id: "1" }),
    // @ts-expect-error 같은 방법을 쓰던 열.
    update().set({ template_transaction_id: "1" }),
    // @ts-expect-error 표에 없는 사유는 타입에서도 걸린다.
    insert().values({ ...row, reason: "재조회실패" }),
  ];
}
