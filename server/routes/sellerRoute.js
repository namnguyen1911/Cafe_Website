import express from 'express';
import { isSellerAuth, sellerLogin, sellerLogout } from '../controllers/sellerController.js';
import authSeller from '../middlewares/authSeller.js';
import { requireSellerCsrf } from '../middlewares/requireCsrf.js';
import { getDashboard } from '../controllers/dashboardController.js';
import { getInventory, getMovements, postAdjustment, patchThreshold } from '../controllers/inventoryController.js';

const sellerRouter = express.Router();

sellerRouter.post('/login',sellerLogin);
sellerRouter.get('/is-auth',authSeller, isSellerAuth);
sellerRouter.get('/dashboard', authSeller, getDashboard);
sellerRouter.get('/inventory', authSeller, getInventory);
sellerRouter.get('/inventory/movements', authSeller, getMovements);
sellerRouter.post('/inventory/:productId/adjust', authSeller, requireSellerCsrf, postAdjustment);
sellerRouter.patch('/inventory/:productId/threshold', authSeller, requireSellerCsrf, patchThreshold);
sellerRouter.post('/logout', authSeller, requireSellerCsrf, sellerLogout);

export default sellerRouter;
