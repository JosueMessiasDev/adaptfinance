import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, sendPasswordResetEmail, onAuthStateChanged, signOut, EmailAuthProvider, reauthenticateWithCredential } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, collection, addDoc, doc, updateDoc, deleteDoc, onSnapshot, query, where, writeBatch, setDoc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// --- COLE SUAS CHAVES AQUI ---
const firebaseConfig = {
  apiKey: "AIzaSyAjWAAYLQelTD7GA7JE-IFLmu3Gl2xg_Eo",
  authDomain: "adapt-finance.firebaseapp.com",
  projectId: "adapt-finance",
  storageBucket: "adapt-finance.firebasestorage.app",
  messagingSenderId: "523277873640",
  appId: "1:523277873640:web:cbb9cbe23c1472bff2745d"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Variáveis Globais
let expenses = []; 
let incomes = []; 
let selectedMonth = ''; 
let editingId = null;
let editingIncomeId = null;
let editingInitialBalanceId = null;
let currentUser = null;
let currentEmpresaId = null; 
let expenseIdToPay = null;
let incomeIdToReceive = null;

let catChartInst = null;
let stChartInst = null;
let metChartInst = null;

let userCategories = [];
const defaultCategories = ["CLT", "PJ", "AUTONOMO", "ESTAGIARIOS", "PEDAGOGIA", "DESPESAS FIXAS", "DESPESAS VARIAVEIS", "EMPRESTIMOS", "IMPOSTOS MENSAIS", "PRO-LABORE"];

let userAccounts = [];
const defaultAccounts = [{ name: "Conta Principal", color: "#3b82f6" }];

function listenToSettings() {
    if (!currentEmpresaId) return;
    const docRef = doc(db, "userSettings", currentEmpresaId);
    onSnapshot(docRef, (docSnap) => {
        if (docSnap.exists()) {
            userCategories = docSnap.data().categories || [...defaultCategories];
            let accs = docSnap.data().accounts || [...defaultAccounts];
            // Garante compatibilidade caso o banco estivesse salvo apenas como texto
            userAccounts = accs.map(a => typeof a === 'string' ? {name: a, color: '#3b82f6'} : a);
        } else {
            userCategories = [...defaultCategories];
            userAccounts = [...defaultAccounts];
        }
        updateCategoryDropdowns();
        renderCategoryList();
        updateAccountDropdowns();
        renderAccountList();
        updateDashboardStats(); 
    });
}

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
    const today = new Date();
    const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const monthInput = document.getElementById('monthInput');
    if (monthInput) { monthInput.value = currentMonthStr; selectedMonth = currentMonthStr; }
    setupEventListeners();
    setupAuthUI();
});

// Autenticação e Configuração
onAuthStateChanged(auth, async (user) => {
    if (user) {
        currentUser = user;
        try {
            const userDoc = await getDoc(doc(db, "users", user.uid));
            if (userDoc.exists() && userDoc.data().empresaId) currentEmpresaId = userDoc.data().empresaId;
            else currentEmpresaId = user.uid;
        } catch (e) { currentEmpresaId = user.uid; }

        document.getElementById('loginOverlay').style.display = 'none';
        document.getElementById('logoutBtn').style.display = 'block';
        listenToExpenses();
        listenToIncomes();
        listenToSettings();
    } else {
        currentUser = null; currentEmpresaId = null;
        document.getElementById('loginOverlay').style.display = 'flex';
        document.getElementById('logoutBtn').style.display = 'none';
        window.showLogin();
        expenses = []; incomes = [];
        renderExpenses(); renderIncomes();
    }
});

function listenToExpenses() {
    if (!currentEmpresaId) return;
    onSnapshot(query(collection(db, "expenses"), where("empresaId", "==", currentEmpresaId)), (snapshot) => {
        expenses = [];
        snapshot.forEach((doc) => expenses.push({ id: doc.id, ...doc.data() }));
        renderExpenses();
    });
}

function listenToIncomes() {
    if (!currentEmpresaId) return;
    onSnapshot(query(collection(db, "incomes"), where("empresaId", "==", currentEmpresaId)), (snapshot) => {
        incomes = [];
        snapshot.forEach((doc) => incomes.push({ id: doc.id, ...doc.data() }));
        renderIncomes();
    });
}

// Lógica de Salvar Despesa
window.saveExpense = async function() {
    const desc = document.getElementById('descInput').value.trim();
    const val = parseFloat(document.getElementById('valueInput').value);
    const day = parseInt(document.getElementById('dueDayInput').value) || 10;
    const cat = document.getElementById('categoryInput').value;
    const isRecurrent = document.getElementById('recurrentInput').checked;

    if (!desc || !val || !cat) return alert('Preencha todos os campos da despesa.');

    const expenseData = { empresaId: currentEmpresaId, description: desc, amount: val, dueDay: day, category: cat, isRecurrent: isRecurrent, payments: {} };

    try {
        if (editingId) {
            await updateDoc(doc(db, "expenses", editingId), { description: desc, amount: val, dueDay: day, category: cat, isRecurrent: isRecurrent });
        } else {
            expenseData.createdAt = selectedMonth;
            await addDoc(collection(db, "expenses"), expenseData);
        }
        toggleAddExpense();
    } catch (e) { alert("Erro: " + e.message); }
}

// Lógica de Salvar Receita
window.saveIncome = async function() {
    const payer = document.getElementById('incomePayer').value.trim();
    const val = parseFloat(document.getElementById('incomeValue').value);
    const date = document.getElementById('incomeDate').value;

    if (!payer || !val || !date) return alert('Preencha todos os campos da receita.');
    const monthRef = date.substring(0, 7); 

    try {
        if (editingIncomeId) {
            await updateDoc(doc(db, "incomes", editingIncomeId), { payer: payer, amount: val, date: date, monthRef: monthRef });
        } else {
            const incomeData = {
                empresaId: currentEmpresaId, payer: payer, amount: val, date: date, monthRef: monthRef,
                status: 'pending', createdAt: new Date().toISOString(), isInitialBalance: false
            };
            await addDoc(collection(db, "incomes"), incomeData);
        }
        toggleAddIncome();
    } catch (e) { alert("Erro: " + e.message); }
}

// Lógica do Saldo Inicial 
window.openInitialBalanceModal = () => {
    editingInitialBalanceId = null;
    document.getElementById('initialBalanceValue').value = '';
    document.getElementById('initialBalanceModal').style.display = 'block';
}
window.closeInitialBalanceModal = () => { document.getElementById('initialBalanceModal').style.display = 'none'; }

window.confirmInitialBalance = async function() {
    const val = parseFloat(document.getElementById('initialBalanceValue').value.replace(',', '.'));
    const acc = document.getElementById('initialBalanceAccount').value;
    
    if (isNaN(val)) return alert("Valor inválido.");
    if (!acc) return alert("Selecione uma conta bancária.");

    try {
        if (editingInitialBalanceId) {
            await updateDoc(doc(db, "incomes", editingInitialBalanceId), { amount: val, account: acc });
        } else {
            const incomeData = {
                empresaId: currentEmpresaId, payer: `💰 SALDO INICIAL (${acc})`, amount: val, date: `${selectedMonth}-01`, monthRef: selectedMonth,
                status: 'received', createdAt: new Date().toISOString(), isInitialBalance: true, account: acc
            };
            await addDoc(collection(db, "incomes"), incomeData);
        }
        closeInitialBalanceModal();
    } catch (e) { alert("Erro: " + e.message); }
}

window.editInitialBalance = async (id) => {
    const inc = incomes.find(x => x.id === id);
    if(!inc) return;
    editingInitialBalanceId = id;
    document.getElementById('initialBalanceValue').value = inc.amount;
    document.getElementById('initialBalanceAccount').value = inc.account || (userAccounts[0] ? userAccounts[0].name : "");
    document.getElementById('initialBalanceModal').style.display = 'block';
}

// Funções de Pagamento (Despesa)
window.togglePayStatus = async function(id) {
    const expense = expenses.find(e => e.id === id);
    if (!expense) return;
    if (expense.payments && expense.payments[selectedMonth]) {
        if(confirm("Cancelar pagamento? O saldo retornará para a conta.")) {
            const newPayments = { ...expense.payments };
            delete newPayments[selectedMonth];
            await updateDoc(doc(db, "expenses", id), { payments: newPayments });
        }
        return;
    }
    expenseIdToPay = id;
    document.getElementById('payModal').style.display = 'block';
}

window.confirmPayment = async function() {
    if (!expenseIdToPay) return;
    const account = document.getElementById('paymentAccountInput').value;
    const method = document.getElementById('paymentMethodInput').value;
    const expense = expenses.find(e => e.id === expenseIdToPay);
    
    if (expense) {
        const newPayments = { ...expense.payments };
        newPayments[selectedMonth] = { paidAt: new Date().toISOString(), value: expense.amount, method: method, account: account };
        await updateDoc(doc(db, "expenses", expenseIdToPay), { payments: newPayments });
        closePayModal();
    }
}
window.closePayModal = () => { document.getElementById('payModal').style.display = 'none'; expenseIdToPay = null; }

// Funções de Recebimento (Receita)
window.toggleIncomeStatus = async function(id) {
    const inc = incomes.find(i => i.id === id);
    if (!inc) return;
    
    if (inc.status === 'received') {
        if(confirm("Cancelar recebimento? O valor será removido do saldo da conta.")) {
            await updateDoc(doc(db, "incomes", id), { status: 'pending', account: null });
        }
        return;
    }
    incomeIdToReceive = id;
    document.getElementById('receiveModal').style.display = 'block';
}

window.confirmReceive = async function() {
    if (!incomeIdToReceive) return;
    const account = document.getElementById('receiveAccountInput').value;
    
    await updateDoc(doc(db, "incomes", incomeIdToReceive), { status: 'received', account: account });
    closeReceiveModal();
}
window.closeReceiveModal = () => { document.getElementById('receiveModal').style.display = 'none'; incomeIdToReceive = null; }

// Cálculos do Dashboard e Cores
function getAccountColor(accName) {
    const acc = userAccounts.find(a => a.name === accName);
    return acc ? acc.color : '#3b82f6'; // Azul padrão se não encontrar
}

window.updateDashboardStats = function() {
    let totalPaid = 0, totalToPay = 0, totalReceived = 0, totalToReceive = 0;
    
    let accountBalances = {};
    userAccounts.forEach(acc => accountBalances[acc.name] = 0);
    accountBalances["Não Classificado"] = 0; 
    
    const monthExpenses = expenses.filter(e => shouldShowExpense(e, selectedMonth));
    monthExpenses.forEach(e => {
        if (getStatus(e, selectedMonth) === 'PAID') totalPaid += e.amount;
        else totalToPay += e.amount;
    });

    const monthIncomes = incomes.filter(i => i.monthRef === selectedMonth && !(i.isInitialBalance || i.payer.includes("SALDO INICIAL")));
    monthIncomes.forEach(i => {
        if (i.status === 'received') totalReceived += i.amount;
        else totalToReceive += i.amount;
    });

    const balance = totalReceived - totalPaid;
    const fmt = (val) => val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    document.getElementById('paidValue').textContent = fmt(totalPaid);
    document.getElementById('toPayValue').textContent = fmt(totalToPay);
    document.getElementById('toReceiveValue').textContent = fmt(totalToReceive);
    
    const balEl = document.getElementById('balanceValue');
    balEl.textContent = fmt(balance);
    balEl.style.color = balance < 0 ? '#e63e5c' : '#00c458'; 

    const badge = document.getElementById('profitBadge');
    if (badge) {
        if (balance > 0) {
            badge.textContent = `Lucro no Mês`; badge.style.background = 'rgba(16, 185, 129, 0.15)'; badge.style.color = '#10b981'; badge.style.display = 'block';
        } else if (balance < 0) {
            badge.textContent = `Prejuízo no Mês`; badge.style.background = 'rgba(239, 68, 68, 0.15)'; badge.style.color = '#ef4444'; badge.style.display = 'block';
        } else badge.style.display = 'none';
    }

    incomes.forEach(i => {
        if (i.status === 'received' && i.monthRef <= selectedMonth) {
            let acc = i.account || "Não Classificado";
            if (accountBalances[acc] === undefined) accountBalances[acc] = 0;
            accountBalances[acc] += i.amount;
        }
    });

    expenses.forEach(e => {
        if (e.payments) {
            for (const [payMonth, payInfo] of Object.entries(e.payments)) {
                if (payMonth <= selectedMonth) {
                    let acc = payInfo.account || "Não Classificado";
                    if (accountBalances[acc] === undefined) accountBalances[acc] = 0;
                    accountBalances[acc] -= (payInfo.value || e.amount);
                }
            }
        }
    });

    // Renderizar Blocos Dinâmicos de Bancos com as CORES corretas
    const bankContainer = document.getElementById('bankCardsContainer');
    if(bankContainer) {
        bankContainer.innerHTML = '';
        for (const [accName, bal] of Object.entries(accountBalances)) {
            if (accName === "Não Classificado" && bal === 0) continue; 
            
            const hexColor = getAccountColor(accName);

            let cardHtml = `
            <div class="stat-card stat-bank-dynamic" style="border: 2px solid ${hexColor}; box-shadow: 0 15px 35px -10px rgba(0,0,0,0.5), inset 0 2px 1px rgba(255,255,255,0.1), 0 0 15px ${hexColor}40;">
                <div class="stat-header">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="${hexColor}" stroke-width="2" style="filter: drop-shadow(0 0 5px ${hexColor}80);">
                        <rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="2" y1="10" x2="22" y2="10"></line>
                    </svg>
                </div>
                <div class="stat-value" style="color: ${hexColor}; text-shadow: 0 0 10px ${hexColor}66;">${fmt(bal)}</div>
                <div class="stat-label" style="color: #e2e8f0; font-weight: 600;">${accName}</div>
            </div>`;
            bankContainer.innerHTML += cardHtml;
        }
    }
}

// Renderização Principal
function shouldShowExpense(expense, monthStr) {
    let createdMonth = expense.createdAt ? expense.createdAt.substring(0, 7) : "";
    if (!createdMonth) return expense.isRecurrent; 
    return expense.isRecurrent ? (monthStr >= createdMonth) : (createdMonth === monthStr);
}

function getStatus(expense, monthStr) {
    if (expense.payments && expense.payments[monthStr]) return 'PAID';
    const today = new Date(); today.setHours(0,0,0,0);
    const [year, month] = monthStr.split('-').map(Number);
    const dueDate = new Date(year, month - 1, expense.dueDay || 10);
    if (today > dueDate) return 'OVERDUE';
    return 'PENDING';
}

window.renderExpenses = function() {
    const tbody = document.getElementById('expensesTableBody');
    if (!tbody) return; tbody.innerHTML = '';

    let filtered = expenses.filter(e => shouldShowExpense(e, selectedMonth));
    const term = document.getElementById('searchInput').value.toLowerCase();
    const stFilter = document.getElementById('filterStatus').value;
    const catFilter = document.getElementById('filterCategory').value;
    const metFilter = document.getElementById('filterMethod').value;

    if (term) filtered = filtered.filter(e => e.description.toLowerCase().includes(term));
    if (catFilter !== 'all') filtered = filtered.filter(e => e.category === catFilter);
    if (stFilter !== 'all') filtered = filtered.filter(e => { const st = getStatus(e, selectedMonth); return (stFilter==='paid' && st==='PAID') || (stFilter==='pending' && st==='PENDING') || (stFilter==='overdue' && st==='OVERDUE'); });
    if (metFilter !== 'all') filtered = filtered.filter(e => e.payments && e.payments[selectedMonth]?.method === metFilter);

    const sortVal = document.getElementById('sortExpense')?.value || 'default';
    if (sortVal === 'az') filtered.sort((a, b) => a.description.localeCompare(b.description));
    else if (sortVal === 'dateAsc') filtered.sort((a, b) => (a.dueDay || 0) - (b.dueDay || 0));

    document.getElementById('expenseCount').textContent = `${filtered.length} despesas`;

    filtered.forEach(e => {
        const st = getStatus(e, selectedMonth);
        const payInfo = e.payments && e.payments[selectedMonth];
        
        let accTag = '';
        if (payInfo?.account) {
            const hex = getAccountColor(payInfo.account);
            accTag = `<br><small style="color:${hex}; font-size:0.75rem; font-weight: bold;">Saída: ${payInfo.account}</small>`;
        }
        
        let badge = '';
        if (st === 'PAID') badge = `<span class="status-badge status-paid" onclick="togglePayStatus('${e.id}')">PAGO (${payInfo?.method})</span>`;
        else if (st === 'OVERDUE') badge = `<span class="status-badge status-overdue" onclick="togglePayStatus('${e.id}')">ATRASADO</span>`;
        else badge = `<span class="status-badge status-future" onclick="togglePayStatus('${e.id}')">ABERTO</span>`;

        tbody.innerHTML += `<tr>
            <td style="font-weight:500">${e.description} ${e.isRecurrent?'<span style="color:#22d3ee">↻</span>':''}</td>
            <td style="color:#94a3b8">${e.category}</td>
            <td class="text-right">R$ ${e.amount.toLocaleString('pt-BR',{minimumFractionDigits:2})}</td>
            <td class="text-center">Dia ${e.dueDay}</td>
            <td class="text-center">${badge}${accTag}</td>
            <td class="text-center">
                <button class="action-btn action-btn-edit" onclick="editExpense('${e.id}')">✎</button>
                <button class="action-btn action-btn-delete" onclick="deleteExpense('${e.id}')">🗑</button>
            </td>
        </tr>`;
    });

    document.getElementById('emptyState').style.display = filtered.length === 0 ? 'block' : 'none';
    document.querySelector('.table-container').style.display = filtered.length === 0 ? 'none' : 'block';
    updateDashboardStats();
}

window.renderIncomes = function() {
    const tbody = document.getElementById('incomesTableBody');
    const initialTbody = document.getElementById('initialBalancesTableBody');
    if (!tbody) return; tbody.innerHTML = ''; if (initialTbody) initialTbody.innerHTML = '';
    
    let filteredIncomes = incomes.filter(i => i.monthRef === selectedMonth && !(i.isInitialBalance || i.payer.includes("SALDO INICIAL")));
    let filteredInitial = incomes.filter(i => i.monthRef === selectedMonth && (i.isInitialBalance || i.payer.includes("SALDO INICIAL")));
    
    const sortVal = document.getElementById('sortIncome')?.value || 'default';
    if (sortVal === 'az') filteredIncomes.sort((a, b) => a.payer.localeCompare(b.payer));
    else if (sortVal === 'dateAsc') filteredIncomes.sort((a, b) => a.date.localeCompare(b.date)); 
    
    filteredIncomes.forEach(inc => {
        const [y, m, d] = inc.date.split('-');
        
        let accTag = '';
        if (inc.account) {
            const hex = getAccountColor(inc.account);
            accTag = `<br><small style="color:${hex}; font-size:0.75rem; font-weight: bold;">Entrada: ${inc.account}</small>`;
        }

        let badge = inc.status === 'received' 
            ? `<span class="status-badge status-paid" onclick="toggleIncomeStatus('${inc.id}')">RECEBIDO</span>`
            : `<span class="status-badge status-future" onclick="toggleIncomeStatus('${inc.id}')">A RECEBER</span>`;

        tbody.innerHTML += `<tr>
            <td style="font-weight:500">${inc.payer}</td>
            <td class="text-right" style="color:#34d399">+ R$ ${inc.amount.toLocaleString('pt-BR',{minimumFractionDigits:2})}</td>
            <td class="text-center">${d}/${m}/${y}</td>
            <td class="text-center">${badge}${accTag}</td>
            <td class="text-center">
                <button class="action-btn action-btn-edit" onclick="editIncome('${inc.id}')">✎</button>
                <button class="action-btn action-btn-delete" onclick="deleteIncome('${inc.id}')">🗑</button>
            </td>
        </tr>`;
    });

    if (initialTbody) {
        filteredInitial.forEach(inc => {
            const hex = getAccountColor(inc.account);
            initialTbody.innerHTML += `<tr>
                <td style="font-weight:700; color:#1e7ca1;">${inc.payer} ${inc.account ? `<small style="color:${hex}; font-weight:bold">(${inc.account})</small>`:''}</td>
                <td class="text-right" style="color:#1e7ca1; font-weight:bold;">R$ ${inc.amount.toLocaleString('pt-BR',{minimumFractionDigits:2})}</td>
                <td class="text-center">
                    <button class="action-btn action-btn-edit" onclick="editInitialBalance('${inc.id}')">✎</button>
                    <button class="action-btn action-btn-delete" onclick="deleteIncome('${inc.id}')">🗑</button>
                </td>
            </tr>`;
        });
    }

    document.getElementById('emptyIncomeState').style.display = filteredIncomes.length === 0 ? 'block' : 'none';
    const initialContainer = document.getElementById('initialBalancesContainer');
    if(initialContainer) initialContainer.style.display = filteredInitial.length === 0 ? 'none' : 'block';
    updateDashboardStats();
}

// Helpers de Forms
window.deleteExpense = async (id) => { if(confirm("Excluir?")) await deleteDoc(doc(db, "expenses", id)); }
window.deleteIncome = async (id) => { if(confirm("Excluir receita?")) await deleteDoc(doc(db, "incomes", id)); }

window.toggleAddExpense = () => {
    const form = document.getElementById('addExpenseForm');
    form.style.display = form.style.display==='none'?'block':'none';
    if(form.style.display==='block') { document.getElementById('descInput').value=''; document.getElementById('valueInput').value=''; document.getElementById('saveButtonText').innerText='Salvar'; editingId=null; }
}
window.toggleAddIncome = () => {
    const form = document.getElementById('addIncomeForm');
    form.style.display = form.style.display==='none'?'block':'none';
    if(form.style.display==='block') { document.getElementById('incomePayer').value=''; document.getElementById('incomeValue').value=''; editingIncomeId=null; document.querySelector('#addIncomeForm .btn-save').textContent = 'Salvar Receita'; }
}

window.editExpense = (id) => {
    const e = expenses.find(x => x.id === id);
    if(!e) return;
    editingId = id;
    document.getElementById('descInput').value = e.description; document.getElementById('valueInput').value = e.amount;
    document.getElementById('dueDayInput').value = e.dueDay; document.getElementById('categoryInput').value = e.category || '';
    document.getElementById('recurrentInput').checked = e.isRecurrent;
    document.getElementById('saveButtonText').innerText = 'Salvar Alterações';
    document.getElementById('addExpenseForm').style.display = 'block';
}

window.editIncome = (id) => {
    const inc = incomes.find(x => x.id === id);
    if(!inc) return;
    editingIncomeId = id;
    document.getElementById('incomePayer').value = inc.payer; document.getElementById('incomeValue').value = inc.amount; document.getElementById('incomeDate').value = inc.date;
    document.querySelector('#addIncomeForm .btn-save').textContent = 'Salvar Alterações';
    document.getElementById('addIncomeForm').style.display = 'block';
    window.scrollTo({ top: 0, behavior: 'smooth' }); 
}

// Auth UI Helpers
window.setupAuthUI = function() { 
    document.getElementById('loginForm').addEventListener('submit', (e) => { 
        e.preventDefault(); 
        signInWithEmailAndPassword(auth, document.getElementById('loginEmail').value, document.getElementById('loginPassword').value).catch(err=>alert("Erro ao entrar: E-mail ou senha incorretos.")); 
    });
    const recoverForm = document.getElementById('recoverForm');
    if (recoverForm) {
        recoverForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            try { await sendPasswordResetEmail(auth, document.getElementById('recEmail').value); alert("Link de recuperação enviado!"); window.showLogin(); } 
            catch (err) { alert("Erro ao enviar link."); }
        });
    }
    window.logout = () => signOut(auth);
    window.showLogin = () => { document.getElementById('recoverFormContainer').style.display='none'; document.getElementById('loginFormContainer').style.display='block'; };
    window.showRecover = () => { document.getElementById('loginFormContainer').style.display='none'; document.getElementById('recoverFormContainer').style.display='block'; };
}
window.setupEventListeners = () => { document.getElementById('monthInput').addEventListener('change', (e) => { selectedMonth = e.target.value; renderExpenses(); renderIncomes(); }); }

// EXPORT/IMPORT CSV, Apagar Mês
window.exportExpensesCSV = function() {
    if (expenses.length === 0) return alert("Nada para exportar.");
    let csvContent = "Descricao;Categoria;Valor;DiaVencimento;Recorrente;Status;FormaPagamento;ContaBancaria\n";
    const filtered = expenses.filter(e => shouldShowExpense(e, selectedMonth));
    filtered.forEach(e => {
        const rawStatus = getStatus(e, selectedMonth); 
        const isPaid = rawStatus === 'PAID';
        const payInfo = e.payments && e.payments[selectedMonth];
        csvContent += [
            e.description, e.category || "OUTROS", e.amount.toFixed(2).replace('.', ','), e.dueDay || 10, e.isRecurrent ? "Sim" : "Nao",
            isPaid ? "PAGO" : "PENDENTE", (isPaid && payInfo?.method) ? payInfo.method : "", (isPaid && payInfo?.account) ? payInfo.account : ""
        ].join(";") + "\n";
    });
    const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob); link.download = `Backup_Despesas_${selectedMonth}.csv`;
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
}
window.triggerImport = function() { document.getElementById('importFile').click(); }
window.downloadImportTemplate = function() {
    const csvContent = "Descricao;Categoria;Valor;DiaVencimento;Recorrente;Status;FormaPagamento\nFuncionario Joao;CLT;1500,00;5;Sim;PAGO;Pix\n";
    const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "Modelo_Importacao.csv";
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
}
window.importExpensesCSV = function(input) {
    const file = input.files[0]; if (!file || !currentEmpresaId) return;
    const reader = new FileReader();
    reader.onload = async function(e) {
        const lines = e.target.result.split('\n'); let successCount = 0; let errorItems = [];
        for (let i = 1; i < lines.length; i++) {
            const line = lines[i].trim(); if (!line) continue;
            let cols = line.split(';'); if (cols.length < 3) cols = line.split(',');
            try {
                const desc = cols[0]?.trim(); const cat = cols[1]?.trim() || "OUTROS";
                const val = parseFloat(cols[2]?.trim().replace('R$', '').replace(/\./g, '').replace(',', '.'));
                if (desc && !isNaN(val)) {
                    if (expenses.some(e => e.description.toLowerCase() === desc.toLowerCase() && shouldShowExpense(e, selectedMonth))) { errorItems.push(`${desc} (Já existe)`); continue; }
                    const expensePayload = { empresaId: currentEmpresaId, description: desc, amount: val, dueDay: parseInt(cols[3])||10, category: cat, isRecurrent: cols[4]?.trim().toLowerCase()==='sim', createdAt: selectedMonth, payments: {} };
                    if ((cols[5]?.trim().toUpperCase()||"") === 'PAGO') expensePayload.payments[selectedMonth] = { paidAt: new Date().toISOString(), value: val, method: cols[6]?.trim()||"Outros", account: (userAccounts[0] ? userAccounts[0].name : "") };
                    await addDoc(collection(db, "expenses"), expensePayload); successCount++;
                } else errorItems.push(desc || `Linha ${i}`);
            } catch (err) { errorItems.push(`Linha ${i}`); }
        }
        alert(`Importação concluída!\n✅ Sucesso: ${successCount}` + (errorItems.length > 0 ? `\n❌ Erros: ${errorItems.length}` : ''));
        input.value = ''; renderExpenses();
    };
    reader.readAsText(file);
}

// Apagar Mês
window.openDeleteAllModal = function() {
    if (!selectedMonth) return alert("Selecione um mês primeiro.");
    document.getElementById('deleteAllMonthSpan').innerText = selectedMonth;
    document.getElementById('deleteAllPassword').value = ''; document.getElementById('deleteAllError').innerText = '';
    document.getElementById('deleteAllModal').style.display = 'block';
}
window.closeDeleteAllModal = function() { document.getElementById('deleteAllModal').style.display = 'none'; }
window.confirmDeleteAll = async function() {
    const pwd = document.getElementById('deleteAllPassword').value; const err = document.getElementById('deleteAllError');
    if (!pwd) return err.innerText = "Digite a senha.";
    try {
        err.innerText = "Limpando o mês... (aguarde)";
        await reauthenticateWithCredential(currentUser, EmailAuthProvider.credential(currentUser.email, pwd));
        const b = writeBatch(db);
        expenses.filter(e => e.createdAt?.substring(0,7) === selectedMonth).forEach(exp => b.delete(doc(db, "expenses", exp.id)));
        incomes.filter(i => i.monthRef === selectedMonth).forEach(inc => b.delete(doc(db, "incomes", inc.id)));
        await b.commit(); closeDeleteAllModal(); alert("Dados do mês excluídos.");
    } catch (e) { err.innerText = "Senha incorreta ou erro no servidor."; }
}

// ==========================================
// MÓDULO DE PDF DINÂMICO
// ==========================================
window.openPdfModal = function() {
    const select = document.getElementById('pdfAccountFilter');
    select.innerHTML = '<option value="ALL">Relatório Geral (Todas as Contas)</option>';
    userAccounts.forEach(a => select.innerHTML += `<option value="${a.name}">${a.name}</option>`);
    document.getElementById('pdfModal').style.display = 'block';
}

window.closePdfModal = function() { document.getElementById('pdfModal').style.display = 'none'; }

window.confirmGeneratePDF = function() {
    const filter = document.getElementById('pdfAccountFilter').value;
    closePdfModal();
    generatePDFReport(filter);
}

window.generatePDFReport = function(accountFilter) {
    if (expenses.length === 0 && incomes.length === 0) {
        return alert("Não há dados neste mês para gerar relatório.");
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    const fmt = (val) => val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    const [year, month] = selectedMonth.split('-');
    const monthStr = `${month}/${year}`;
    
    let totalReceived = 0, totalToReceive = 0;
    
    // Filtrar Incomes pelo Mês E Conta (se aplicável)
    let monthIncomes = incomes.filter(i => i.monthRef === selectedMonth);
    if (accountFilter !== 'ALL') {
        monthIncomes = monthIncomes.filter(i => i.account === accountFilter);
    }

    monthIncomes.forEach(i => {
        if (i.status === 'received') totalReceived += i.amount;
        else totalToReceive += i.amount;
    });

    let totalPaid = 0, totalToPay = 0;
    
    // Filtrar Expenses pelo Mês E Conta (se aplicável)
    let monthExpenses = expenses.filter(e => shouldShowExpense(e, selectedMonth));
    const paidExpenses = [];
    const unpaidExpenses = [];

    monthExpenses.forEach(e => {
        const st = getStatus(e, selectedMonth);
        const payInfo = e.payments && e.payments[selectedMonth];
        
        if (st === 'PAID') {
            // Se estou filtrando por conta, só considero a despesa se ela foi paga com ESTA conta
            if (accountFilter === 'ALL' || (payInfo && payInfo.account === accountFilter)) {
                totalPaid += e.amount;
                paidExpenses.push(e);
            }
        } else {
            // Se estou filtrando por uma conta específica, despesas "A Pagar" não tem conta definida ainda.
            // Para não confundir, num relatório de Conta Específica mostramos apenas o que efetivamente saiu dela.
            if (accountFilter === 'ALL') {
                totalToPay += e.amount;
                unpaidExpenses.push(e);
            }
        }
    });

    const balance = totalReceived - totalPaid;

    try {
        const img = document.querySelector('.logo-img');
        if (img && img.complete && img.naturalHeight !== 0) {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const imgData = canvas.toDataURL('image/png');
            doc.addImage(imgData, 'PNG', 14, 10, 25, 25 * (img.naturalHeight/img.naturalWidth));
        }
    } catch(e) { console.log("Logo não carregada no PDF", e); }

    doc.setFontSize(22);
    doc.setTextColor(34, 211, 238); 
    doc.text("Adapt Finance", 45, 20);
    
    doc.setFontSize(12);
    doc.setTextColor(100, 116, 139);
    
    let subtitleTxt = `Relatório de Fluxo de Caixa | Mês Referência: ${monthStr}`;
    if (accountFilter !== 'ALL') subtitleTxt += ` | CONTA: ${accountFilter}`;
    doc.text(subtitleTxt, 45, 28);

    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text("RESUMO FINANCEIRO DO MÊS", 14, 45);

    doc.setFillColor(241, 245, 249);
    doc.rect(14, 50, 85, 22, 'F');
    doc.rect(110, 50, 85, 22, 'F');
    
    if (accountFilter === 'ALL') {
        doc.rect(14, 75, 85, 22, 'F');
        doc.rect(110, 75, 85, 22, 'F');
    }

    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text("Receitas Pagas (Entrada Real)", 18, 56);
    doc.text("Despesas Pagas (Saída Real)", 114, 56);
    
    if (accountFilter === 'ALL') {
        doc.text("A Receber (Previsão)", 18, 81);
        doc.text("A Pagar / Atrasado (Pendente)", 114, 81);
    }

    doc.setFontSize(14);
    doc.setTextColor(16, 185, 129); 
    doc.text(fmt(totalReceived), 18, 65);
    doc.setTextColor(239, 68, 68); 
    doc.text(fmt(totalPaid), 114, 65);
    
    if (accountFilter === 'ALL') {
        doc.setTextColor(245, 158, 11); 
        doc.text(fmt(totalToReceive), 18, 90);
        doc.setTextColor(239, 68, 68); 
        doc.text(fmt(totalToPay), 114, 90);
    }

    doc.setFontSize(14);
    const isPositive = balance >= 0;
    doc.setTextColor(isPositive ? 16 : 239, isPositive ? 185 : 68, isPositive ? 129 : 68);
    const yPos = accountFilter === 'ALL' ? 108 : 85;
    doc.text(`Saldo Final no Mês (Recebido - Pago): ${fmt(balance)}`, 14, yPos);

    let startY = yPos + 15;

    doc.autoTable({
        startY: startY,
        head: [['Receitas / Entradas', 'Data', 'Status', 'Valor', 'Conta']],
        body: monthIncomes.map(i => {
            const [y, m, d] = i.date.split('-');
            return [i.payer, `${d}/${m}/${y}`, i.status === 'received' ? 'RECEBIDO' : 'A RECEBER', fmt(i.amount), i.account || '-'];
        }),
        theme: 'grid',
        headStyles: { fillColor: [16, 185, 129] },
        styles: { fontSize: 9 }
    });

    doc.autoTable({
        startY: doc.lastAutoTable.finalY + 15,
        head: [['Despesas PAGAS', 'Categoria', 'Venc.', 'Pagamento', 'Valor', 'Conta']],
        body: paidExpenses.map(e => {
            const payInfo = e.payments[selectedMonth];
            return [e.description, e.category || '-', `Dia ${e.dueDay}`, payInfo.method || '-', fmt(e.amount), payInfo.account || '-'];
        }),
        theme: 'grid',
        headStyles: { fillColor: [59, 130, 246] },
        styles: { fontSize: 9 }
    });

    if (accountFilter === 'ALL' && unpaidExpenses.length > 0) {
        doc.autoTable({
            startY: doc.lastAutoTable.finalY + 15,
            head: [['Despesas A PAGAR', 'Categoria', 'Venc.', 'Status', 'Valor']],
            body: unpaidExpenses.map(e => {
                const st = getStatus(e, selectedMonth);
                return [e.description, e.category || '-', `Dia ${e.dueDay}`, st === 'OVERDUE' ? 'ATRASADO' : 'PENDENTE', fmt(e.amount)];
            }),
            theme: 'grid',
            headStyles: { fillColor: [239, 68, 68] },
            styles: { fontSize: 9 }
        });
    }

    const pageCount = doc.internal.getNumberOfPages();
    for(let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(150);
        const now = new Date().toLocaleString('pt-BR');
        doc.text(`Gerado em ${now} - Adapt Finance`, 14, doc.internal.pageSize.height - 10);
        doc.text(`Página ${i} de ${pageCount}`, doc.internal.pageSize.width - 25, doc.internal.pageSize.height - 10);
    }

    doc.save(`Relatorio_${accountFilter === 'ALL' ? 'Geral' : accountFilter}_${monthStr.replace('/','_')}.pdf`);
}

// ==========================================
// MÓDULO DE GRÁFICOS RESTAURADO
// ==========================================
window.openChartsModal = function() {
    const monthExpenses = expenses.filter(e => shouldShowExpense(e, selectedMonth));
    
    if (monthExpenses.length === 0) {
        return alert("Nenhuma despesa lançada neste mês para gerar gráficos.");
    }

    const catData = {};
    const stData = { 'Pago': 0, 'Pendente': 0, 'Atrasado': 0 };
    const metData = {};

    monthExpenses.forEach(e => {
        const val = e.amount;
        const cat = e.category || 'Outros';
        catData[cat] = (catData[cat] || 0) + val;
        
        const st = getStatus(e, selectedMonth);
        if (st === 'PAID') stData['Pago'] += val;
        else if (st === 'OVERDUE') stData['Atrasado'] += val;
        else stData['Pendente'] += val;

        const payInfo = e.payments && e.payments[selectedMonth];
        const method = (st === 'PAID' && payInfo && payInfo.method) ? payInfo.method : 'Não Pago';
        metData[method] = (metData[method] || 0) + val;
    });

    document.getElementById('chartsModal').style.display = 'flex';
    renderCharts(catData, stData, metData);
}

window.closeChartsModal = function() { document.getElementById('chartsModal').style.display = 'none'; }

function renderCharts(catData, stData, metData) {
    if (catChartInst) catChartInst.destroy();
    if (stChartInst) stChartInst.destroy();
    if (metChartInst) metChartInst.destroy();

    function addPercentagesToLabels(labels, dataArray) {
        const total = dataArray.reduce((sum, val) => sum + val, 0);
        return labels.map((label, index) => {
            if (total === 0) return `${label} (0%)`;
            const percent = ((dataArray[index] / total) * 100).toFixed(1);
            return `${label} - ${percent}%`;
        });
    }

    const catValues = Object.values(catData);
    const catLabelsPerc = addPercentagesToLabels(Object.keys(catData), catValues);

    const stValues = [stData['Pago'], stData['Pendente'], stData['Atrasado']];
    const stLabelsPerc = addPercentagesToLabels(['Pago', 'Pendente', 'Atrasado'], stValues);

    const metValues = Object.values(metData);
    const metLabelsPerc = addPercentagesToLabels(Object.keys(metData), metValues);

    const commonOptions = {
        responsive: true, maintainAspectRatio: true, 
        plugins: {
            legend: { position: 'bottom', labels: { boxWidth: 15, font: { size: 12, weight: 'bold' }, padding: 15 } },
            tooltip: {
                callbacks: { label: function(context) { return ` R$ ${context.raw.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`; } },
                bodyFont: { size: 14 }, padding: 12
            }
        }
    };

    const ctxCat = document.getElementById('categoryChart').getContext('2d');
    catChartInst = new Chart(ctxCat, {
        type: 'doughnut',
        data: { labels: catLabelsPerc, datasets: [{ data: catValues, backgroundColor: ['#00a0f4', '#00df64', '#ff5978', '#ffee00', '#8b5cf6', '#f97316', '#0ea5e9', '#cbd5e1'], borderWidth: 2, borderColor: '#ffffff' }] },
        options: commonOptions
    });

    const ctxSt = document.getElementById('statusChart').getContext('2d');
    stChartInst = new Chart(ctxSt, {
        type: 'doughnut',
        data: { labels: stLabelsPerc, datasets: [{ data: stValues, backgroundColor: ['#ffee00', '#ff5978', '#dc2626'], borderWidth: 2, borderColor: '#ffffff' }] },
        options: commonOptions
    });

    const ctxMet = document.getElementById('methodChart').getContext('2d');
    metChartInst = new Chart(ctxMet, {
        type: 'pie', 
        data: { labels: metLabelsPerc, datasets: [{ data: metValues, backgroundColor: ['#64748b', '#00a0f4', '#00df64', '#f59e0b', '#8b5cf6'], borderWidth: 2, borderColor: '#ffffff' }] },
        options: commonOptions
    });
}

window.downloadChartsPDF = function() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('landscape'); 
    const [year, month] = selectedMonth.split('-');
    const monthStr = `${month}/${year}`;

    doc.setFontSize(22); doc.setTextColor(0, 160, 244); doc.text("Adapt Finance", 50, 20);
    doc.setFontSize(12); doc.setTextColor(100, 116, 139); doc.text(`Análise Gráfica de Despesas  |  Mês Referência: ${monthStr}`, 50, 28);
    doc.setFontSize(14); doc.setTextColor(51, 65, 85);
    
    if (catChartInst) { doc.text("Despesas por Categoria", 40, 55, { align: "center" }); doc.addImage(catChartInst.toBase64Image(), 'PNG', 10, 60, 75, 75); }
    if (stChartInst) { doc.text("Status de Pagamento", 148, 55, { align: "center" }); doc.addImage(stChartInst.toBase64Image(), 'PNG', 110, 60, 75, 75); }
    if (metChartInst) { doc.text("Forma de Pagamento", 255, 55, { align: "center" }); doc.addImage(metChartInst.toBase64Image(), 'PNG', 212, 60, 75, 75); }

    doc.setFontSize(9); doc.setTextColor(150); doc.text(`Gerado em ${new Date().toLocaleString('pt-BR')} - Adapt Finance`, 14, 200);
    doc.save(`Graficos_Adapt_${monthStr.replace('/','_')}.pdf`);
}

// GERENCIADOR DE CATEGORIAS
window.openCategoryModal = function() { document.getElementById('categoryModal').style.display = 'flex'; }
window.closeCategoryModal = function() { document.getElementById('categoryModal').style.display = 'none'; }
window.addNewCategory = async function() {
    const newVal = document.getElementById('newCategoryInput').value.trim().toUpperCase();
    if (!newVal || userCategories.includes(newVal)) return;
    try { await setDoc(doc(db, "userSettings", currentEmpresaId), { categories: [...userCategories, newVal] }, { merge: true }); document.getElementById('newCategoryInput').value = ''; } 
    catch (e) { alert("Erro: " + e.message); }
}
window.deleteCategory = async function(cat) {
    if (!confirm(`Excluir a categoria "${cat}"?`)) return;
    try { await setDoc(doc(db, "userSettings", currentEmpresaId), { categories: userCategories.filter(c => c !== cat) }, { merge: true }); } 
    catch (e) { alert("Erro: " + e.message); }
}
function updateCategoryDropdowns() {
    const addSelect = document.getElementById('categoryInput'); const filterSelect = document.getElementById('filterCategory');
    if (addSelect) { addSelect.innerHTML = '<option value="" disabled selected>Selecione a Categoria *</option>' + userCategories.map(c => `<option value="${c}">${c}</option>`).join('') + '<option value="-">Outros / Sem Categoria</option>'; }
    if (filterSelect) { filterSelect.innerHTML = '<option value="all">Categoria: Todas</option>' + userCategories.map(c => `<option value="${c}">${c}</option>`).join(''); }
}
function renderCategoryList() {
    const list = document.getElementById('categoryList');
    if (list) list.innerHTML = userCategories.map(c => `<li style="display:flex; justify-content:space-between; align-items:center; padding: 12px 16px; border-bottom: 1px solid #e2e8f0;"><span style="font-weight: 600; color: #475569;">${c}</span><button class="action-btn action-btn-delete" onclick="deleteCategory('${c}')" style="font-size: 1.2rem; background: rgba(255,89,120,0.1); border-radius: 8px; padding: 5px 10px;">🗑</button></li>`).join('');
}

// GERENCIADOR DE CONTAS BANCÁRIAS (COM CORES)
window.openAccountModal = function() { document.getElementById('accountModal').style.display = 'flex'; }
window.closeAccountModal = function() { document.getElementById('accountModal').style.display = 'none'; }
window.addNewAccount = async function() {
    const newVal = document.getElementById('newAccountInput').value.trim().toUpperCase();
    const newColor = document.getElementById('newAccountColor').value;
    if (!newVal || userAccounts.some(a => a.name === newVal)) return;
    try { 
        await setDoc(doc(db, "userSettings", currentEmpresaId), { accounts: [...userAccounts, { name: newVal, color: newColor }] }, { merge: true }); 
        document.getElementById('newAccountInput').value = ''; 
    } 
    catch (e) { alert("Erro: " + e.message); }
}
window.deleteAccount = async function(accName) {
    if (!confirm(`Excluir a conta "${accName}"? O histórico em lançamentos antigos será mantido.`)) return;
    try { await setDoc(doc(db, "userSettings", currentEmpresaId), { accounts: userAccounts.filter(a => a.name !== accName) }, { merge: true }); } 
    catch (e) { alert("Erro: " + e.message); }
}
function updateAccountDropdowns() {
    const ops = userAccounts.map(a => `<option value="${a.name}">${a.name}</option>`).join('');
    ['paymentAccountInput', 'receiveAccountInput', 'initialBalanceAccount'].forEach(id => {
        const el = document.getElementById(id);
        if(el) { const v = el.value; el.innerHTML = ops; if (userAccounts.some(a => a.name === v)) el.value = v; }
    });
}
function renderAccountList() {
    const list = document.getElementById('accountList');
    if (list) list.innerHTML = userAccounts.map(a => `<li style="display:flex; justify-content:space-between; align-items:center; padding: 12px 16px; border-bottom: 1px solid #e2e8f0;"><div style="display:flex; align-items:center; gap:10px;"><div style="width:16px; height:16px; border-radius:50%; background:${a.color};"></div><span style="font-weight: 600; color: #475569;">${a.name}</span></div><button class="action-btn action-btn-delete" onclick="deleteAccount('${a.name}')" style="font-size: 1.2rem; background: rgba(255,89,120,0.1); border-radius: 8px; padding: 5px 10px;">🗑</button></li>`).join('');
}