import InventoryBoard from '@/components/admin/InventoryBoard';

export default function AdminApartments() {
  return (
    <InventoryBoard
      itemType="stay"
      title="Apartments"
      subtitle="Live availability, rates and terms"
      noun="apartment"
      loadLabel="Live availability needs the inventory service. Bookings are unaffected."
    />
  );
}
