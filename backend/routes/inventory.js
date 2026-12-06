const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const { createItem, getItems, getItemById, updateItem, deleteItem, assignItem, addMaintenanceLog, getInventoryStats } = require('../controllers/inventoryController');

const router = express.Router();
const INVENTORY_MANAGERS = ['collegeAdmin', 'superadmin', 'warden', 'librarian', 'transport', 'accountant'];
router.use(protect, sameCollege, requireSubscription);

router.route('/')
  .post(authorize(...INVENTORY_MANAGERS), createItem)
  .get(getItems);

router.get('/stats', authorize(...INVENTORY_MANAGERS), getInventoryStats);
router.route('/:id')
  .get(getItemById)
  .put(authorize(...INVENTORY_MANAGERS), updateItem)
  .delete(authorize('collegeAdmin', 'superadmin'), deleteItem);

router.post('/:id/assign', authorize(...INVENTORY_MANAGERS), assignItem);
router.post('/:id/maintenance', authorize(...INVENTORY_MANAGERS), addMaintenanceLog);

module.exports = router;
