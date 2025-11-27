import React, { useState, useEffect, useMemo } from 'react';
import { Trash2, Plus, Minus, Package, TrendingUp, ShoppingCart, DollarSign, History, AlertCircle, FileText, Download, Truck, ExternalLink } from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged, signInWithCustomToken } from 'firebase/auth';
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';

// --- Firebase Configuration & Initialization ---
const firebaseConfig = {
  apiKey: "AIzaSyBHxY7Bou7fvxzIEdGaefSB_NCI8-Ci77Q",
  authDomain: "tingbereat-studio-stock.firebaseapp.com",
  projectId: "tingbereat-studio-stock",
  storageBucket: "tingbereat-studio-stock.firebasestorage.app",
  messagingSenderId: "82984086186",
  appId: "1:82984086186:web:b3344fcb1319df5e763ed3",
  measurementId: "G-4WHKZ724Z7"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// --- Main App Component ---
export default function App() {
  const [user, setUser] = useState(null);
  const [products, setProducts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [activeTab, setActiveTab] = useState('inventory');
  const [notification, setNotification] = useState(null);

  // Form States
  const [newProduct, setNewProduct] = useState({ name: '', cost: '', price: '', stock: 0 });
  
  // Transaction Form (Modified for Import Details)
  const [transForm, setTransForm] = useState({ 
    productId: '', 
    quantity: 1,
    // New fields for Import
    orderId: '',
    trackingId: '',
    costJPY: '',
    exchangeRate: '0.22', // Default ballpark rate
    costTWD: '' // Calculated
  });

  // --- Auth & Data Loading ---
  useEffect(() => {
    const initAuth = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(auth, __initial_auth_token);
      } else {
        await signInAnonymously(auth);
      }
    };
    initAuth();
    const unsubscribe = onAuthStateChanged(auth, setUser);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;

    // Load Products
    const prodRef = collection(db, 'products');
    const unsubscribeProd = onSnapshot(prodRef, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setProducts(data);
    }, (error) => console.error("Error loading products:", error));

    // Load Transactions
    const transRef = collection(db, 'transactions');
    const unsubscribeTrans = onSnapshot(transRef, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      // Client-side sort by date (newest first)
      data.sort((a, b) => (b.timestamp?.seconds || 0) - (a.timestamp?.seconds || 0));
      setTransactions(data);
    }, (error) => console.error("Error loading transactions:", error));

    return () => {
      unsubscribeProd();
      unsubscribeTrans();
    };
  }, [user]);

  // --- Helpers ---
  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 3000);
  };

  const formatMoney = (amount, currency = 'TWD') => {
    return new Intl.NumberFormat('zh-TW', { 
      style: 'currency', 
      currency: currency, 
      minimumFractionDigits: currency === 'JPY' ? 0 : 0 
    }).format(amount);
  };

  const exportToCSV = () => {
    // Filter only Purchase (in) transactions
    const purchases = transactions.filter(t => t.type === 'in');
    
    if (purchases.length === 0) {
      showNotification('目前沒有進貨紀錄可匯出', 'error');
      return;
    }

    // Define CSV Headers
    const headers = ['日期', '訂單編號', '物流單號', '商品名稱', '數量', '日幣單價', '匯率', '台幣成本(單價)', '總成本(台幣)'];
    
    // Map data to CSV rows
    const rows = purchases.map(t => {
      const date = t.timestamp ? new Date(t.timestamp.seconds * 1000).toLocaleDateString() : '';
      return [
        date,
        `"${t.orderId || ''}"`, // Quote to prevent CSV breaking on commas
        `"${t.trackingId || ''}"`,
        `"${t.productName}"`,
        t.quantity,
        t.costJPY || 0,
        t.exchangeRate || 0,
        t.unitCost, // TWD Cost
        t.totalAmount // Total TWD
      ].join(',');
    });

    // Combine and trigger download
    const csvContent = "\uFEFF" + [headers.join(','), ...rows].join('\n'); // Add BOM for Excel Chinese support
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `進貨紀錄_${new Date().toLocaleDateString()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // --- Effects ---
  // Auto-calculate TWD cost when JPY or Rate changes
  useEffect(() => {
    if (transForm.costJPY && transForm.exchangeRate) {
      const twd = Math.ceil(Number(transForm.costJPY) * Number(transForm.exchangeRate));
      setTransForm(prev => ({ ...prev, costTWD: twd }));
    }
  }, [transForm.costJPY, transForm.exchangeRate]);

  // --- Actions ---
  const handleAddProduct = async (e) => {
    e.preventDefault();
    if (!newProduct.name || !newProduct.cost || !newProduct.price) {
      showNotification('請填寫完整商品資訊', 'error');
      return;
    }

    try {
      await addDoc(collection(db, 'artifacts', appId, 'users', user.uid, 'products'), {
        name: newProduct.name,
        cost: Number(newProduct.cost),
        price: Number(newProduct.price),
        stock: Number(newProduct.stock) || 0,
        createdAt: serverTimestamp()
      });
      setNewProduct({ name: '', cost: '', price: '', stock: 0 });
      showNotification('商品已新增');
    } catch (err) {
      showNotification('新增失敗', 'error');
    }
  };

  const handleDeleteProduct = async (id) => {
    if(!window.confirm("確定要刪除此商品嗎？相關交易紀錄會保留，但無法再選擇此商品。")) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'products', id));
      showNotification('商品已刪除');
    } catch (err) {
      showNotification('刪除失敗', 'error');
    }
  };

  const handleTransaction = async (type) => {
    const { productId, quantity, orderId, trackingId, costJPY, exchangeRate, costTWD } = transForm;
    const qty = Number(quantity);
    
    if (!productId || qty <= 0) {
      showNotification('請選擇商品並輸入有效數量', 'error');
      return;
    }

    const product = products.find(p => p.id === productId);
    if (!product) return;

    if (type === 'out' && product.stock < qty) {
      showNotification(`庫存不足！目前僅剩 ${product.stock}`, 'error');
      return;
    }

    // For Import: Use entered TWD cost or fallback to product's default cost
    // For Sale: Use product's current default cost
    const finalUnitCost = type === 'in' ? (Number(costTWD) || product.cost) : product.cost;
    const totalAmount = type === 'in' ? (finalUnitCost * qty) : (product.price * qty);

    try {
      const transactionData = {
        type,
        productId,
        productName: product.name,
        quantity: qty,
        unitCost: finalUnitCost,
        unitPrice: product.price,
        totalAmount,
        profit: type === 'out' ? ((product.price - product.cost) * qty) : 0,
        timestamp: serverTimestamp()
      };

      // Add JPY details if it's an import
      if (type === 'in') {
        transactionData.orderId = orderId;
        transactionData.trackingId = trackingId;
        transactionData.costJPY = Number(costJPY) || 0;
        transactionData.exchangeRate = Number(exchangeRate) || 0;
      }

      // 1. Record Transaction
      await addDoc(collection(db, 'artifacts', appId, 'users', user.uid, 'transactions'), transactionData);

      // 2. Update Stock & Cost (Weighted Average or Last Price? Let's use Last Price for simplicity and update the base cost)
      const updates = {
        stock: type === 'in' ? product.stock + qty : product.stock - qty
      };
      
      // If importing, update the product's base cost to the new TWD cost so future sales use this cost
      if (type === 'in' && Number(costTWD) > 0) {
        updates.cost = Number(costTWD);
      }

      await updateDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'products', productId), updates);

      // Reset Form
      setTransForm(prev => ({ 
        ...prev, 
        quantity: 1, 
        orderId: '', 
        trackingId: '', 
        costJPY: '', 
        costTWD: '' 
      }));
      
      showNotification(type === 'in' ? '進貨成功 (已更新成本)' : '銷售成功');
    } catch (err) {
      console.error(err);
      showNotification('交易失敗', 'error');
    }
  };

  // --- Statistics ---
  const stats = useMemo(() => {
    const totalSales = transactions
      .filter(t => t.type === 'out')
      .reduce((acc, curr) => acc + (curr.totalAmount || 0), 0);
    
    const totalProfit = transactions
      .filter(t => t.type === 'out')
      .reduce((acc, curr) => acc + (curr.profit || 0), 0);

    const inventoryValue = products.reduce((acc, curr) => acc + (curr.cost * curr.stock), 0);

    const now = new Date();
    const thisMonthSales = transactions
      .filter(t => t.type === 'out' && t.timestamp && new Date(t.timestamp.seconds * 1000).getMonth() === now.getMonth())
      .reduce((acc, curr) => acc + (curr.totalAmount || 0), 0);

    return { totalSales, totalProfit, inventoryValue, thisMonthSales };
  }, [transactions, products]);


  // --- Render Functions ---

  const renderInventory = () => (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100">
        <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
          <Plus className="w-5 h-5 text-indigo-600" /> 新增商品檔案
        </h3>
        <form onSubmit={handleAddProduct} className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="block text-xs font-medium text-gray-500 mb-1">商品名稱</label>
            <input
              type="text"
              required
              className="w-full p-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none transition"
              placeholder="例如：藍色原子筆"
              value={newProduct.name}
              onChange={e => setNewProduct({...newProduct, name: e.target.value})}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">預設成本 ($)</label>
            <input
              type="number"
              required
              min="0"
              className="w-full p-2 border border-gray-200 rounded-lg outline-none"
              placeholder="0"
              value={newProduct.cost}
              onChange={e => setNewProduct({...newProduct, cost: e.target.value})}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">零售價格 ($)</label>
            <input
              type="number"
              required
              min="0"
              className="w-full p-2 border border-gray-200 rounded-lg outline-none"
              placeholder="0"
              value={newProduct.price}
              onChange={e => setNewProduct({...newProduct, price: e.target.value})}
            />
          </div>
           <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">初始庫存</label>
            <input
              type="number"
              min="0"
              className="w-full p-2 border border-gray-200 rounded-lg outline-none"
              placeholder="0"
              value={newProduct.stock}
              onChange={e => setNewProduct({...newProduct, stock: e.target.value})}
            />
          </div>
          <button type="submit" className="col-span-2 mt-2 bg-indigo-600 text-white py-2 rounded-lg hover:bg-indigo-700 font-medium transition-colors">
            建立商品檔案
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 border-b border-gray-50 bg-gray-50/50">
          <h3 className="font-bold text-gray-800">現有庫存列表 ({products.length})</h3>
        </div>
        {products.length === 0 ? (
          <div className="p-8 text-center text-gray-400">尚無商品資料</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="p-4 font-medium">名稱</th>
                  <th className="p-4 font-medium">成本/售價</th>
                  <th className="p-4 font-medium text-center">庫存量</th>
                  <th className="p-4 font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {products.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50/50">
                    <td className="p-4 font-medium text-gray-800">{p.name}</td>
                    <td className="p-4 text-gray-600">
                      <div className="text-xs">進: <span className="text-gray-900">${p.cost}</span></div>
                      <div className="text-xs">售: <span className="text-emerald-600 font-medium">${p.price}</span></div>
                    </td>
                    <td className="p-4 text-center">
                      <span className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${p.stock <= 5 ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'}`}>
                        {p.stock}
                      </span>
                    </td>
                    <td className="p-4 text-right">
                      <button 
                        onClick={() => handleDeleteProduct(p.id)}
                        className="text-gray-400 hover:text-red-500 transition-colors p-2"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );

  const renderOperations = (mode) => {
    // mode: 'in' (Purchase) or 'out' (Sale)
    const isSale = mode === 'out';
    const activeProducts = products;

    return (
      <div className="max-w-md mx-auto">
        <div className={`p-6 rounded-2xl shadow-sm border ${isSale ? 'bg-emerald-50 border-emerald-100' : 'bg-blue-50 border-blue-100'}`}>
          <div className="flex items-center gap-3 mb-6">
            <div className={`p-3 rounded-full ${isSale ? 'bg-emerald-100 text-emerald-600' : 'bg-blue-100 text-blue-600'}`}>
              {isSale ? <ShoppingCart className="w-6 h-6" /> : <Package className="w-6 h-6" />}
            </div>
            <div>
              <h2 className={`text-xl font-bold ${isSale ? 'text-emerald-900' : 'text-blue-900'}`}>
                {isSale ? '銷售出貨' : '日幣進貨'}
              </h2>
              <p className={`text-sm ${isSale ? 'text-emerald-600' : 'text-blue-600'}`}>
                {isSale ? '紀錄賣出的商品，計算獲利' : '輸入日幣成本與匯率，自動算台幣'}
              </p>
            </div>
          </div>

          <div className="space-y-4">
            {/* Import Specific Fields */}
            {!isSale && (
              <div className="grid grid-cols-2 gap-3 p-3 bg-white/60 rounded-xl border border-blue-100">
                 <div className="col-span-2">
                  <label className="block text-xs font-bold text-blue-800 mb-1">訂單編號 (Order ID)</label>
                  <input
                    type="text"
                    className="w-full p-2 text-sm border border-blue-200 rounded-lg outline-none"
                    placeholder="例如：JP-20231001"
                    value={transForm.orderId}
                    onChange={e => setTransForm({ ...transForm, orderId: e.target.value })}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-blue-800 mb-1">物流追蹤碼 (Tracking)</label>
                  <div className="relative">
                    <Truck className="w-4 h-4 absolute left-2 top-2.5 text-blue-400" />
                    <input
                      type="text"
                      className="w-full p-2 pl-8 text-sm border border-blue-200 rounded-lg outline-none"
                      placeholder="例如：1234567890"
                      value={transForm.trackingId}
                      onChange={e => setTransForm({ ...transForm, trackingId: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">選擇商品</label>
              <select
                className="w-full p-3 bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-opacity-50 outline-none transition"
                style={{ borderColor: isSale ? '#10b981' : '#3b82f6' }}
                value={transForm.productId}
                onChange={e => setTransForm({ ...transForm, productId: e.target.value })}
              >
                <option value="">-- 請選擇 --</option>
                {activeProducts.map(p => (
                  <option key={p.id} value={p.id} disabled={isSale && p.stock <= 0}>
                    {p.name} (庫存: {p.stock})
                  </option>
                ))}
              </select>
            </div>

            {/* Price Calculation for Import */}
            {!isSale && transForm.productId && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                   <label className="block text-xs font-medium text-gray-500 mb-1">日幣單價 (JPY)</label>
                   <input
                    type="number"
                    className="w-full p-2 border border-blue-200 rounded-lg outline-none"
                    placeholder="¥"
                    value={transForm.costJPY}
                    onChange={e => setTransForm({ ...transForm, costJPY: e.target.value })}
                  />
                </div>
                <div>
                   <label className="block text-xs font-medium text-gray-500 mb-1">當下匯率</label>
                   <input
                    type="number"
                    step="0.0001"
                    className="w-full p-2 border border-blue-200 rounded-lg outline-none"
                    placeholder="0.22"
                    value={transForm.exchangeRate}
                    onChange={e => setTransForm({ ...transForm, exchangeRate: e.target.value })}
                  />
                </div>
                <div className="col-span-2">
                   <label className="block text-xs font-medium text-gray-500 mb-1">折合台幣單價 (自動計算)</label>
                   <input
                    type="number"
                    readOnly
                    className="w-full p-2 bg-gray-50 border border-gray-200 rounded-lg outline-none text-blue-600 font-bold"
                    value={transForm.costTWD}
                  />
                  <p className="text-[10px] text-gray-400 mt-1">* 此次進貨將更新商品資料的「成本價」</p>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">數量</label>
              <div className="flex items-center">
                <button 
                  onClick={() => setTransForm(prev => ({ ...prev, quantity: Math.max(1, Number(prev.quantity) - 1) }))}
                  className="p-3 bg-white border border-gray-200 rounded-l-xl hover:bg-gray-50"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  type="number"
                  min="1"
                  className="w-full p-3 text-center border-y border-gray-200 outline-none"
                  value={transForm.quantity}
                  onChange={e => setTransForm({ ...transForm, quantity: e.target.value })}
                />
                <button 
                  onClick={() => setTransForm(prev => ({ ...prev, quantity: Number(prev.quantity) + 1 }))}
                  className="p-3 bg-white border border-gray-200 rounded-r-xl hover:bg-gray-50"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Preview Calculation */}
            {transForm.productId && (
              <div className="bg-white/50 p-4 rounded-xl text-sm space-y-2">
                {(() => {
                  const p = products.find(prod => prod.id === transForm.productId);
                  if (!p) return null;
                  
                  // For Sale: use product price. For Import: use calculated TWD cost
                  const unitPrice = isSale ? p.price : (Number(transForm.costTWD) || 0);
                  const total = unitPrice * transForm.quantity;
                  const profit = isSale ? (p.price - p.cost) * transForm.quantity : 0;
                  
                  return (
                    <>
                      <div className="flex justify-between">
                        <span>{isSale ? '售價' : '進貨成本'}:</span>
                        <span>{formatMoney(unitPrice)}</span>
                      </div>
                      <div className="flex justify-between font-bold pt-2 border-t border-gray-200/50">
                        <span>總金額:</span>
                        <span className="text-lg">{formatMoney(total)}</span>
                      </div>
                      {isSale && (
                        <div className="flex justify-between text-emerald-600">
                          <span>預估毛利:</span>
                          <span>+{formatMoney(profit)}</span>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            <button
              onClick={() => handleTransaction(mode)}
              disabled={!transForm.productId}
              className={`w-full py-3 rounded-xl font-bold text-white shadow-lg transform active:scale-95 transition-all ${
                !transForm.productId 
                  ? 'bg-gray-300 cursor-not-allowed shadow-none' 
                  : isSale ? 'bg-emerald-500 hover:bg-emerald-600 shadow-emerald-200' : 'bg-blue-500 hover:bg-blue-600 shadow-blue-200'
              }`}
            >
              確認{isSale ? '銷售' : '進貨'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderReports = () => (
    <div className="space-y-6">
      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500 mb-1">本月銷售額</p>
          <p className="text-2xl font-bold text-gray-800">{formatMoney(stats.thisMonthSales)}</p>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500 mb-1">歷史總獲利 (毛利)</p>
          <p className="text-2xl font-bold text-emerald-600">{formatMoney(stats.totalProfit)}</p>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500 mb-1">庫存總成本</p>
          <p className="text-2xl font-bold text-blue-600">{formatMoney(stats.inventoryValue)}</p>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <p className="text-sm text-gray-500 mb-1">商品品項數</p>
          <p className="text-2xl font-bold text-purple-600">{products.length}</p>
        </div>
      </div>

      {/* Export Actions */}
      <div className="flex justify-end">
        <button 
          onClick={exportToCSV}
          className="flex items-center gap-2 bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition shadow-sm"
        >
          <Download className="w-4 h-4" /> 匯出進貨紀錄 (CSV)
        </button>
      </div>

      {/* Transaction History */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-4 border-b border-gray-50 flex justify-between items-center">
          <h3 className="font-bold text-gray-800 flex items-center gap-2">
            <History className="w-5 h-5" /> 近期交易紀錄
          </h3>
          <span className="text-xs text-gray-400">顯示最近 50 筆</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="p-4">時間</th>
                <th className="p-4">類型</th>
                <th className="p-4">內容</th>
                <th className="p-4 text-center">數量</th>
                <th className="p-4 text-right">總金額(台幣)</th>
                <th className="p-4 text-right">備註</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {transactions.slice(0, 50).map(t => (
                <tr key={t.id} className="hover:bg-gray-50/50">
                  <td className="p-4 text-gray-500 whitespace-nowrap">
                    {t.timestamp ? new Date(t.timestamp.seconds * 1000).toLocaleDateString() : '-'}
                  </td>
                  <td className="p-4">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      t.type === 'in' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {t.type === 'in' ? '進貨' : '銷售'}
                    </span>
                  </td>
                  <td className="p-4 text-gray-800">
                    <div className="font-medium">{t.productName}</div>
                    {t.type === 'in' && t.orderId && (
                      <div className="text-xs text-gray-400 mt-1">單號: {t.orderId}</div>
                    )}
                  </td>
                  <td className="p-4 text-center text-gray-600">{t.quantity}</td>
                  <td className="p-4 text-right font-mono">{formatMoney(t.totalAmount)}</td>
                  <td className={`p-4 text-right text-xs`}>
                    {t.type === 'in' ? (
                      <div className="text-gray-400">
                        {t.costJPY ? `¥${t.costJPY} (匯率${t.exchangeRate})` : '-'}
                      </div>
                    ) : (
                      <span className="text-emerald-600">利潤 {formatMoney(t.profit)}</span>
                    )}
                  </td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-gray-400">尚無交易紀錄</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="text-center text-gray-500 animate-pulse">
          <Package className="w-12 h-12 mx-auto mb-2 text-indigo-400" />
          <p>系統載入中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-900 pb-20 md:pb-0">
      {/* Toast Notification */}
      {notification && (
        <div className={`fixed top-4 right-4 z-50 px-6 py-3 rounded-xl shadow-lg transform transition-all animate-bounce ${
          notification.type === 'error' ? 'bg-red-500 text-white' : 'bg-gray-800 text-white'
        }`}>
          <div className="flex items-center gap-2">
            {notification.type === 'error' ? <AlertCircle className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
            {notification.msg}
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-white shadow-sm border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="bg-indigo-600 p-2 rounded-lg">
              <Package className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-purple-600 hidden sm:block">
              庫存與營收小幫手
            </h1>
          </div>
          <div className="text-xs text-gray-400">User: {user.uid.slice(0, 6)}...</div>
        </div>
      </header>

      {/* Mobile Navigation (Bottom) */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 z-20 pb-safe">
        <div className="flex justify-around items-center h-16">
          <button onClick={() => setActiveTab('inventory')} className={`flex flex-col items-center p-2 ${activeTab === 'inventory' ? 'text-indigo-600' : 'text-gray-400'}`}>
            <Package className="w-6 h-6" />
            <span className="text-[10px] mt-1">庫存</span>
          </button>
          <button onClick={() => setActiveTab('purchase')} className={`flex flex-col items-center p-2 ${activeTab === 'purchase' ? 'text-blue-600' : 'text-gray-400'}`}>
            <Plus className="w-6 h-6" />
            <span className="text-[10px] mt-1">進貨</span>
          </button>
          <button onClick={() => setActiveTab('sales')} className={`flex flex-col items-center p-2 ${activeTab === 'sales' ? 'text-emerald-600' : 'text-gray-400'}`}>
            <ShoppingCart className="w-6 h-6" />
            <span className="text-[10px] mt-1">銷售</span>
          </button>
          <button onClick={() => setActiveTab('reports')} className={`flex flex-col items-center p-2 ${activeTab === 'reports' ? 'text-purple-600' : 'text-gray-400'}`}>
            <TrendingUp className="w-6 h-6" />
            <span className="text-[10px] mt-1">報表</span>
          </button>
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto p-4 md:p-8">
        
        {/* Desktop Navigation (Tabs) */}
        <div className="hidden md:flex gap-4 mb-8">
          {[
            { id: 'inventory', label: '庫存管理', icon: Package, color: 'indigo' },
            { id: 'purchase', label: '日幣進貨', icon: Plus, color: 'blue' },
            { id: 'sales', label: '銷售出貨', icon: ShoppingCart, color: 'emerald' },
            { id: 'reports', label: '營收報表', icon: TrendingUp, color: 'purple' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-6 py-3 rounded-xl font-medium transition-all ${
                activeTab === tab.id 
                  ? `bg-${tab.color}-100 text-${tab.color}-700 shadow-sm ring-1 ring-${tab.color}-200` 
                  : 'bg-white text-gray-500 hover:bg-gray-50'
              }`}
            >
              <tab.icon className="w-5 h-5" />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div className="animate-fade-in">
          {activeTab === 'inventory' && renderInventory()}
          {activeTab === 'purchase' && renderOperations('in')}
          {activeTab === 'sales' && renderOperations('out')}
          {activeTab === 'reports' && renderReports()}
        </div>
      </main>
    </div>
  );
}