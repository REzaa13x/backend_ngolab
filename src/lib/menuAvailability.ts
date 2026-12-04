export const RETAIL_UNLIMITED_SQL = "(outlet = 'coworking' AND category = 'Retail')";

export function isUnlimitedRetail(menu: { outlet?: unknown; category?: unknown }) {
  return menu.outlet === 'coworking' && menu.category === 'Retail';
}

export function serializeMenu(menu: any) {
  const isActive = menu.is_active === undefined ? true : Boolean(menu.is_active);
  const unlimited = isUnlimitedRetail(menu);
  const inventoryAvailable = unlimited || (menu.inventory_available === undefined ? Boolean(menu.in_stock) : Boolean(menu.inventory_available));
  const override = menu.availability_override || 'auto';
  const inStock = isActive && override === 'auto' && inventoryAvailable;
  const unavailableReason = !isActive ? 'archived' : override === 'force_off' ? 'manual' : !inventoryAvailable ? 'inventory' : 'available';
  return {
    id: menu.id,
    name: menu.name,
    category: menu.category,
    price: Number(menu.price),
    inStock,
    displayed: inStock ? 1 : 0,
    stock: unlimited ? null : Number(menu.stock || 0),
    stockMode: unlimited ? 'unlimited' : 'finite',
    outlet: menu.outlet,
    image: menu.image_url,
    description: menu.description || '',
    isActive,
    inventoryAvailable,
    availabilityOverride: override,
    availabilityReason: menu.availability_reason || '',
    availabilityUpdatedBy: menu.availability_updated_by || '',
    availabilityUpdatedAt: menu.availability_updated_at,
    unavailableReason,
    source: 'local'
  };
}

export type MenuAvailabilityOverride = 'auto' | 'force_off';
export type MenuAvailabilityReason = 'available' | 'archived' | 'manual' | 'inventory';

export function getEffectiveMenuAvailability(
  isActive: boolean,
  override: MenuAvailabilityOverride,
  inventoryAvailable: boolean
): boolean {
  return Boolean(isActive && override !== 'force_off' && inventoryAvailable);
}

export function getMenuAvailabilityReason(input: {
  isActive: boolean;
  override: MenuAvailabilityOverride;
  inventoryAvailable: boolean;
}): MenuAvailabilityReason {
  if (!input.isActive) return 'archived';
  if (input.override === 'force_off') return 'manual';
  if (!input.inventoryAvailable) return 'inventory';
  return 'available';
}
