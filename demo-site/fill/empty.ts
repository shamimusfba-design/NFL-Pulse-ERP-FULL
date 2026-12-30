// Demo mode off: the ERP as it is on the first day of real entry. Lists, logins, rules and settings stay, every entry goes.
const STAY = ['User', 'Role', 'Permission', 'UserRole', 'RolePermission', 'UserBuyer', 'UserPreference', 'Factory', 'Section', 'Floor', 'Line', 'MachinePool', 'Buyer', 'SubcontractMill', 'KnitMachine', 'DyeingMachine', 'YarnCount',
  'ReferenceValue', 'FactorySetting', 'FactoryLimit', 'QualitySetting', 'IeSetting', 'IeQcoRule', 'KnitLossRule', 'CostRateSet', 'TrimsRack', 'TrimsBuyerItems', 'TrimsBuyerPlaces', 'demo_info', '_prisma_migrations'];

export async function empty(db: any) {
  const { rows } = await db.query(`select table_name t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> all($1)`, [STAY]);
  // Without "cascade": a list that hangs on an entry shows up as an error in the test, not as a list that is suddenly gone.
  await db.exec(`truncate ${rows.map((r: { t: string }) => `"${r.t}"`).join(', ')}`);
  await db.query(`delete from "Buyer" where code = 'Buyer not given'`);
}
