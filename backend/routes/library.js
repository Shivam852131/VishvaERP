const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const {
  addBook,
  bulkImportBooks,
  getBooks,
  getBookById,
  getBookByISBN,
  updateBook,
  deleteBook,
  issueBook,
  adminIssueBook,
  reserveBook,
  fulfillReservation,
  cancelReservation,
  renewBook,
  returnBook,
  markBookLost,
  payFine,
  scanOverdue,
  sendOverdueReminders,
  getIssueRecords,
  getMyIssues,
  getLibraryBorrowers,
  getLibraryStats,
  exportLibraryReport,
} = require('../controllers/libraryController');

const router = express.Router();
const LIBRARY_MANAGERS = ['collegeAdmin', 'superadmin', 'librarian'];
router.use(protect, sameCollege, requireSubscription);

// Books Catalog
router.route('/books')
  .get(getBooks)
  .post(authorize(...LIBRARY_MANAGERS), addBook);

router.route('/')
  .get(getBooks)
  .post(authorize(...LIBRARY_MANAGERS), addBook);

router.post('/bulk', authorize(...LIBRARY_MANAGERS), bulkImportBooks);
router.post('/books/bulk', authorize(...LIBRARY_MANAGERS), bulkImportBooks);
router.get('/borrowers', authorize(...LIBRARY_MANAGERS, 'faculty'), getLibraryBorrowers);
router.get('/books/mine', getMyIssues);
router.get('/books/isbn/:isbn', getBookByISBN);
router.get('/isbn/:isbn', getBookByISBN);

router.route('/books/:id')
  .get(getBookById)
  .put(authorize(...LIBRARY_MANAGERS), updateBook)
  .delete(authorize(...LIBRARY_MANAGERS), deleteBook);

// Issue & Circulation Lifecycle
router.post('/issue', authorize(...LIBRARY_MANAGERS, 'faculty', 'student'), issueBook);
router.post('/admin-issue', authorize(...LIBRARY_MANAGERS, 'faculty'), adminIssueBook);
router.post('/books/:id/issue', authorize(...LIBRARY_MANAGERS, 'faculty', 'student'), issueBook);

router.post('/reserve', authorize(...LIBRARY_MANAGERS, 'faculty', 'student'), reserveBook);
router.post('/books/:id/reserve', authorize(...LIBRARY_MANAGERS, 'faculty', 'student'), reserveBook);
router.post('/fulfill-reservation/:id', authorize(...LIBRARY_MANAGERS, 'faculty'), fulfillReservation);
router.post('/cancel-reservation/:id', authorize(...LIBRARY_MANAGERS, 'faculty', 'student'), cancelReservation);

// Renew / return are limited to the borrower (students and their parents),
// library staff (librarian / faculty) and administrators. Without a role gate and an
// ownership check any authenticated user could return another user's book
// (clearing their fine) or extend any due date indefinitely.
router.post('/renew/:id', authorize(...LIBRARY_MANAGERS, 'faculty', 'student', 'parent'), renewBook);
router.post('/renew', authorize(...LIBRARY_MANAGERS, 'faculty', 'student', 'parent'), renewBook);

router.post('/return/:id', authorize(...LIBRARY_MANAGERS, 'faculty', 'student', 'parent'), returnBook);
router.post('/return', authorize(...LIBRARY_MANAGERS, 'faculty', 'student', 'parent'), returnBook);
router.post('/lost/:id', authorize(...LIBRARY_MANAGERS), markBookLost);

router.post('/pay-fine/:id', authorize(...LIBRARY_MANAGERS, 'student', 'parent'), payFine);
router.post('/scan-overdue', authorize(...LIBRARY_MANAGERS), scanOverdue);
router.post('/remind-overdue', authorize(...LIBRARY_MANAGERS), sendOverdueReminders);

// Circulation Records & Reports
router.get('/issues', authorize(...LIBRARY_MANAGERS, 'faculty'), getIssueRecords);
router.get('/all-issues', authorize(...LIBRARY_MANAGERS, 'faculty'), getIssueRecords);
router.get('/my-issues', getMyIssues);
// Available to every role (the student dashboard shows catalogue and personal
// loan counters). Institution-wide fine revenue is stripped from the response
// for non-administrators/non-librarians inside the controller.
router.get('/stats', authorize(...LIBRARY_MANAGERS, 'student', 'faculty', 'parent'), getLibraryStats);
router.get('/export', authorize(...LIBRARY_MANAGERS), exportLibraryReport);

module.exports = router;
