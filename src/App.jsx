import React, { useState, useEffect, useCallback, useRef } from 'react';
import './App.css';
import {
  collection,
  addDoc,
  getDocs,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  Timestamp
} from 'firebase/firestore';
import { db } from './firebase';
import axios from 'axios';
import { CLIENT_CONFIG } from './config';
import { getAuth, signInAnonymously } from "firebase/auth";

console.log("Firebase config loaded:", {
  apiKey: !!import.meta.env.VITE_FIREBASE_API_KEY,
  wasender: !!import.meta.env.VITE_WASENDER_API_KEY
});

// Add this helper function at the top of your file
const getCurrentLocalDate = () => {
  return new Date().toLocaleDateString('en-IN', { 
    timeZone: 'Asia/Kolkata', // Change to your timezone
    weekday: 'long',          // Add full day name (e.g., "Monday")
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};
const getClientCollections = () => {
  return CLIENT_CONFIG.clients[CLIENT_CONFIG.currentClient].collections;
};
const getToday = () => {
  const now = new Date();
  // For testing purposes only - remove this line in production
  // now.setDate(now.getDate() + 1); // Uncomment to simulate next day
  return now.toISOString().split('T')[0];
};

const isValidPhone = (phone) => {
  if (!phone) return false;
  const cleaned = phone.replace(/\D/g, '');
  return cleaned.length >= 10;
};

const formatPhone = (phone) => {
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) return `+91${cleaned}`; // For Indian numbers
  return `+${cleaned}`;
};

// Add this right after your imports but before the App component
class MessageQueue {
  constructor(updateProgress) {
    this.queue = [];
    this.isProcessing = false;
    this.concurrencyLimit = 1; // Start with 1 concurrent message
    this.activeSends = 0;
    this.baseDelay = 5000; // 5 seconds between messages
    this.updateProgress = updateProgress;
    this.completionCallback = null; 
  }

  add(message) {
    this.queue.push(message);
    this.updateProgress(prev => ({ ...prev, total: prev.total + 1 }));
    this.processQueue();
    this.failedNumbers = [];
  }

  onComplete(callback) {
    this.completionCallback = callback;
  }


  async processQueue() {
    while (this.queue.length > 0 && this.activeSends < this.concurrencyLimit) {
      this.activeSends++;
      const message = this.queue.shift();

      try {
        await this.sendMessage(message);
        this.updateProgress(prev => ({ ...prev, sent: prev.sent + 1 }));
      } catch (error) {
        console.error('Message failed:', error);
        this.updateProgress(prev => ({ ...prev, failed: prev.failed + 1 }));
      } finally {
        this.activeSends--;
        await new Promise(resolve => setTimeout(resolve, this.baseDelay));
        this.processQueue(); // Continue processing
      }
    }
  }
  async sendMessage({ phone, message, studentName}) {


    const response = await axios.post(
      import.meta.env.VITE_WASENDER_API_URL,
      { to: phone, text: message },  // Changed from messageText to message
      {
        headers: {
          'Authorization': `Bearer ${import.meta.env.VITE_WASENDER_API_KEY}`,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      }
    );

    // Handle rate limiting
    if (response.headers['x-ratelimit-remaining'] === '0') {
      const resetTime = parseInt(response.headers['x-ratelimit-reset'] || '60');
      this.baseDelay = resetTime * 1000;
    }

    return response;
  }
}


function App() {
  // State management
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [data, setData] = useState({ batches: [], students: [], attendance: [] });
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [selectedTab, setSelectedTab] = useState('attendance');
  const [date, setDate] = useState(getToday());
  const [message, setMessage] = useState('');
  const [newBatch, setNewBatch] = useState('');
  const [newStudent, setNewStudent] = useState({ name: '', phone: '', phone2: '', batchId: '' });
  const [isSending, setIsSending] = useState(false);
  const [testData, setTestData] = useState({
    testName: '',
    totalMarks: '',
    marks: {}
  });
  const [initialized, setInitialized] = useState(false);
  const [progress, setProgress] = useState({ total: 0, sent: 0, failed: 0 });
  const messageQueue = useRef(new MessageQueue(setProgress));

  // Data loading
  // Data loading
  useEffect(() => {
    const fetchData = async () => {
      console.group("Firestore Data Loading");
      try {
        const collections = getClientCollections();
        console.log("Loading data from:", collections);

        const [batchesSnapshot, studentsSnapshot, attendanceSnapshot] = await Promise.all([
          getDocs(collection(db, collections.batches)),
          getDocs(collection(db, collections.students)),
          getDocs(collection(db, collections.attendance))
        ]);

        console.log("Loaded documents:", {
          batches: batchesSnapshot.size,
          students: studentsSnapshot.size,
          attendance: attendanceSnapshot.size
        });

        setData({
          batches: batchesSnapshot.docs.map(d => ({ id: d.id, ...d.data() })),
          students: studentsSnapshot.docs.map(d => ({ id: d.id, ...d.data() })),
          attendance: attendanceSnapshot.docs.map(d => ({ id: d.id, ...d.data() }))
        });

      } catch (error) {
        console.error("Load error:", {
          message: error.message,
          code: error.code,
          stack: error.stack
        });
        setMessage(`Error: ${error.message}`);
      } finally {
        setInitialized(true);
        console.groupEnd();
      }
    };

    // Initialize auth
    const auth = getAuth();

    // Handle auth state
    const unsubscribe = auth.onAuthStateChanged(user => {
      if (user) {
        console.log("User authenticated:", user.uid);
        fetchData();
      } else {
        console.log("No user, signing in anonymously");
        signInAnonymously(auth).catch(e => console.error("Anonymous sign-in failed:", e));
      }
    });

    return () => unsubscribe();
  }, []);

  // Add this near your other useEffect hooks
  useEffect(() => {
    // Update date every minute (adjust interval as needed)
    const interval = setInterval(() => {
      setDate(getToday());
    }, 60000); // 60,000ms = 1 minute

    return () => clearInterval(interval);
  }, []);

  // Auto mark present on refresh
  useEffect(() => {
    const handleBeforeUnload = () => {
      // Save a flag in localStorage that we're refreshing
      localStorage.setItem('autoPresentOnRefresh', 'true');
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, []);

  useEffect(() => {
    if (initialized && selectedBatch) {
      const shouldAutoPresent = localStorage.getItem('autoPresentOnRefresh') === 'true';

      if (shouldAutoPresent) {
        markAllPresent();
        // Clear the flag so we don't do it again unless another refresh happens
        localStorage.removeItem('autoPresentOnRefresh');
      }
    }
  }, [initialized, selectedBatch]);

  // Helper functions
  const getStudentsForBatch = useCallback((batchId) => {
    return data.students.filter(s => s.batchId === batchId);
  }, [data.students]);

  /*const getTodaysAttendance = useCallback(() => {
    if (!selectedBatch) return [];
    const today = getToday();
    const record = data.attendance.find(r => r.batchId === selectedBatch && r.date === today) || { students: [] };

    // Ensure students is always an array
    const studentIds = record.students || [];

    return getStudentsForBatch(selectedBatch).map(s => ({
      ...s,
      present: studentIds.includes(s.id)
    }));
  }, [selectedBatch, data.attendance, getStudentsForBatch]);*/

  const getTodaysAttendance = useCallback(() => {
    if (!selectedBatch) return [];
    const today = getToday();

    // Find the attendance record or create a default one
    const record = data.attendance.find(r => r.batchId === selectedBatch && r.date === today);

    // Get the student IDs, defaulting to empty array if not found
    const studentIds = record?.students || [];

    // Get all students in the batch
    const batchStudents = getStudentsForBatch(selectedBatch);

    // Return students with attendance status
    return batchStudents.map(s => ({
      ...s,
      present: studentIds.includes(s.id)
    }));
  }, [selectedBatch, data.attendance, getStudentsForBatch]);

  const markAllPresent = async () => {
    if (!selectedBatch) return;

    try {
      const today = getToday();
      const docRef = doc(db, getClientCollections().attendance, `${selectedBatch}_${today}`);
      const studentsInBatch = getStudentsForBatch(selectedBatch);

      // Get all student IDs in the batch
      const allStudentIds = studentsInBatch.map(student => student.id);

      // Create/update attendance record with all students marked present
      await setDoc(docRef, {
        batchId: selectedBatch,
        date: today,
        students: allStudentIds
      });

      // Update local state
      setData(prev => ({
        ...prev,
        attendance: prev.attendance.filter(r => !(r.batchId === selectedBatch && r.date === today))
          .concat({
            batchId: selectedBatch,
            date: today,
            students: allStudentIds
          })
      }));

      setMessage('All students marked as present for today');
    } catch (error) {
      console.error("Error marking all present:", error);
      setMessage('Failed to mark all present');
    }
  };

  // Attendance functions
  /*const toggleAttendance = async (studentId, isCurrentlyPresent) => {
    try {
      const today = getToday();
      const docRef = doc(db, 'attendance', `${selectedBatch}_${today}`);
      const docSnap = await getDoc(docRef);

      let attendanceData = {
        batchId: selectedBatch,
        date: today,
        students: docSnap.exists() ? [...docSnap.data().students] : []
      };

      if (isCurrentlyPresent) {
        attendanceData.students = attendanceData.students.filter(id => id !== studentId);
      } else {
        if (!attendanceData.students.includes(studentId)) {
          attendanceData.students.push(studentId);
        }
      }

      await setDoc(docRef, attendanceData);

      setData(prev => ({
        ...prev,
        attendance: prev.attendance.filter(r => !(r.batchId === selectedBatch && r.date === today))
          .concat(attendanceData)
      }));

      setMessage(`Student marked ${isCurrentlyPresent ? 'absent' : 'present'}`);
    } catch (error) {
      console.error("Error updating attendance:", error);
      setMessage(`Failed to update: ${error.message}`);
    }
  };*/

  const toggleAttendance = async (studentId, isCurrentlyPresent) => {
    try {
      const today = getToday();
      setDate(today); // Update the state with today's date
      const docRef = doc(db, getClientCollections().attendance, `${selectedBatch}_${today}`);
      const docSnap = await getDoc(docRef);

      // Initialize with empty students array (SAFETY CHECK #1)
      let attendanceData = {
        batchId: selectedBatch,
        date: today,
        students: [] // Always starts as array
      };

      // If document exists, safely copy its data (SAFETY CHECK #2)
      if (docSnap.exists()) {
        attendanceData.students = [...(docSnap.data().students || [])];
      }

      // Final array validation (SAFETY CHECK #3)
      if (!Array.isArray(attendanceData.students)) {
        attendanceData.students = [];
      }

      // Your existing toggle logic remains unchanged below
      if (isCurrentlyPresent) {
        attendanceData.students = attendanceData.students.filter(id => id !== studentId);
      } else {
        if (!attendanceData.students.includes(studentId)) {
          attendanceData.students.push(studentId);
        }
      }

      await setDoc(docRef, attendanceData);

      setData(prev => ({
        ...prev,
        attendance: prev.attendance.filter(r => !(r.batchId === selectedBatch && r.date === today))
          .concat(attendanceData)
      }));

      setMessage(`Student marked ${isCurrentlyPresent ? 'absent' : 'present'}`);
    } catch (error) {
      console.error("Error updating attendance:", error);
      setMessage(`Failed to update: ${error.message}`);
    }
  };

  // Message sending functions
  // In sendAbsenceMessages:
  const sendAbsenceMessages = async () => {
    const today = getToday();
    const absentStudents = getTodaysAttendance().filter(s => !s.present && (s.phone || s.phone2));

    if (absentStudents.length === 0) {
      setMessage('No absent students with phone numbers');
      return;
    }

    setIsSending(true);
    setProgress({ total: 0, sent: 0, failed: 0 });
    setMessage('Starting message queue...');

    // Create a fresh message queue
    messageQueue.current = new MessageQueue(setProgress);

    // Add completion handler
    messageQueue.current.onComplete(() => {
      setIsSending(false);
      setMessage('Absence notifications completed');
    });

    // Add all messages to queue
    absentStudents.forEach(student => {
      const messageText = `Dear Parent,\n${student.name} was absent today (${getCurrentLocalDate()}).`;

      if (student.phone && isValidPhone(student.phone)) {
        messageQueue.current.add({
          phone: formatPhone(student.phone),
          message: messageText,
          studentName: student.name
        });
      }

      if (student.phone2 && isValidPhone(student.phone2)) {
        messageQueue.current.add({
          phone: formatPhone(student.phone2),
          message: messageText,
          studentName: student.name
        });
      }
    });

    // Start processing the queue
    messageQueue.current.processQueue();
  };

  // Make similar changes to sendTestMarks (send to both numbers)

  // Batch management
  const addBatch = async () => {
    if (!newBatch.trim()) {
      setMessage("Batch name required");
      return;
    }

    try {
      const docRef = await addDoc(collection(db, getClientCollections().batches), {
        name: newBatch.trim(),
        createdAt: Timestamp.now()
      });

      setData(prev => ({
        ...prev,
        batches: [...prev.batches, { id: docRef.id, name: newBatch.trim() }]
      }));
      setNewBatch('');
      setMessage(`Batch "${newBatch}" added`);
    } catch (error) {
      console.error("Error adding batch:", error);
      setMessage("Failed to add batch");
    }
  };

  // Student management
  const addStudent = async () => {
    if (!newStudent.name.trim() || !newStudent.batchId) {
      setMessage("Name and batch required");
      return;
    }

    try {
        const docRef = await addDoc(collection(db, getClientCollections().students), {
        name: newStudent.name.trim(),
        phone: newStudent.phone.trim(),
        phone2: newStudent.phone2.trim(), 
        batchId: newStudent.batchId,
        createdAt: Timestamp.now()
      });

      setData(prev => ({
        ...prev,
        students: [...prev.students, { 
          id: docRef.id, 
          ...newStudent,
          phone: newStudent.phone.trim(),
          phone2: newStudent.phone2.trim()
        }]
      }));
      setNewStudent({ name: '', phone: '', phone2: '', batchId: '' });
      setMessage(`Student "${newStudent.name}" added`);
    } catch (error) {
      console.error("Error adding student:", error);
      setMessage("Failed to add student");
    }
  };

  const deleteStudent = async (studentId) => {
    if (!window.confirm('Delete this student?')) return;

    try {
      await deleteDoc(doc(db, getClientCollections().students, studentId));
      setData(prev => ({
        ...prev,
        students: prev.students.filter(s => s.id !== studentId)
      }));
      setMessage('Student deleted');
    } catch (error) {
      console.error("Error deleting student:", error);
      setMessage("Failed to delete");
    }
  };

  // History functions
  const getStudentAttendanceHistory = (studentId) => {
    return data.attendance
      .filter(record => record.students?.includes(studentId))
      .map(record => ({
        date: record.date,
        status: 'Absent',
        batch: data.batches.find(b => b.id === record.batchId)?.name || 'Unknown'
      }));
  };

  // Test management
  const sendTestMarks = async () => {
    if (!testData.testName || !testData.totalMarks) {
      setMessage('Test name and total marks required');
      return;
    }

    setIsSending(true);
    setProgress({ total: 0, sent: 0, failed: 0 }); // Reset progress
    setMessage('Starting test results queue...');

    const students = getStudentsForBatch(selectedBatch);

    // Add all messages to queue
    students.forEach(student => {
      const marks = testData.marks[student.id];
      if (!marks?.obtained) return;

      const message = `Dear Parent,\n${student.name} scored ${marks.obtained}/${testData.totalMarks} in ${testData.testName}.`;

      if (student.phone && isValidPhone(student.phone)) {
        messageQueue.current.add({
          phone: formatPhone(student.phone),
          message: message,
          studentName: student.name
        });
      }

      if (student.phone2 && isValidPhone(student.phone2)) {
        messageQueue.current.add({
          phone: formatPhone(student.phone2),
          message: message,
          studentName: student.name
        });
      }
    });
  };

  // Render functions
  const renderBatches = () => (
    <div className="batches-list">
      <h2>Select Batch</h2>
      {data.batches.length === 0 ? (
        <p>No batches available</p>
      ) : (
        <ul>
          {data.batches.map(batch => (
            <li key={batch.id}>
              <button 
                onClick={() => setSelectedBatch(batch.id)} 
                className="batch-button"
              >
                {batch.name} {/* Changed from "View Attendance" to batch name */}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const renderAttendance = () => {
    const batch = data.batches.find(b => b.id === selectedBatch);
    const todaysAttendance = getTodaysAttendance();
    const absentCount = todaysAttendance.filter(s => !s.present).length;

    return (
      <div className="attendance-section">
        <button onClick={() => setSelectedBatch(null)} className="back-button">
          ← Back to Batches
        </button>

        <h2>{batch?.name} Attendance — {getCurrentLocalDate()}</h2>

        <div className="table-container">
          <table className="attendance-table">
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {todaysAttendance.map(student => (
                <tr key={student.id}>
                  <td className="student-name">
                    {student.name}
                  </td>
                  <td className="attendance-status">
                    {student.present ? '✅ Present' : '❌ Absent'}
                  </td>
                  <td className="attendance-actions">
                    <button 
                      onClick={() => toggleAttendance(student.id, student.present)}
                      className={student.present ? 'mark-absent' : 'mark-present'}
                    >
                      {student.present ? 'Mark Absent' : 'Mark Present'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="actions">
          <button 
            onClick={sendAbsenceMessages} 
            disabled={isSending || absentCount === 0}
            className="send-button"
          >
            {isSending ? 'Sending...' : `Send Notifications (${absentCount})`}
          </button>
        </div>
      </div>
    );
  };

  const renderManagement = () => (
    <div className="management-section">
      <h2>Batch Management</h2>
      <div className="add-batch">
        <input
          type="text"
          placeholder="New batch name"
          value={newBatch}
          onChange={e => setNewBatch(e.target.value)}
        />
        <button onClick={addBatch}>Add Batch</button>
      </div>

      <h2>Student Management</h2>
      <div className="add-student">
        <input
          type="text"
          placeholder="Student name"
          value={newStudent.name}
          onChange={e => setNewStudent({...newStudent, name: e.target.value})}
        />

        <input
          type="text"
          placeholder="Phone number (primary)"
          value={newStudent.phone}
          onChange={e => setNewStudent({...newStudent, phone: e.target.value})}
        />
        <input
          type="text"
          placeholder="Phone number (secondary)"
          value={newStudent.phone2}
          onChange={e => setNewStudent({...newStudent, phone2: e.target.value})}
        />
        <select
          value={newStudent.batchId}
          onChange={e => setNewStudent({...newStudent, batchId: e.target.value})}
        >
          <option value="">Select Batch</option>
          {data.batches.map(batch => (
            <option key={batch.id} value={batch.id}>{batch.name}</option>
          ))}
        </select>
        <button onClick={addStudent}>Add Student</button>
      </div>

      <h2>Current Students</h2>
      <div className="student-list">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
               <th>Phone (Secondary)</th>
              <th>Batch</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {data.students.map(student => {
              const batch = data.batches.find(b => b.id === student.batchId);
              return (
                <tr key={student.id}>
                  <td>{student.name}</td>
                  <td>{student.phone || 'N/A'}</td>
                  <td>{batch?.name || 'Unknown'}</td>
                  <td>
                    <button 
                      onClick={() => deleteStudent(student.id)}
                      className="delete-button"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  const renderHistory = () => {
    if (!selectedStudent) {
      return (
        <div className="history-section">
          <h2>Select a Student to View History</h2>
          <table className="student-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Batch</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.students.map(student => {
                const batch = data.batches.find(b => b.id === student.batchId);
                return (
                  <tr key={student.id}>
                    <td>{student.name}</td>
                    <td>{batch?.name || 'Unknown'}</td>
                    <td>
                      <button 
                        onClick={() => setSelectedStudent(student.id)}
                        className="view-button"
                      >
                        View History
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ); 
    }

    const student = data.students.find(s => s.id === selectedStudent);
    const history = getStudentAttendanceHistory(selectedStudent);
    const batch = data.batches.find(b => b.id === student.batchId);

    return (
      <div className="history-section">
        <button onClick={() => setSelectedStudent(null)} className="back-button">
          ← Back to All Students
        </button>
        <h2>Attendance History for {student.name} ({batch?.name || 'Unknown'})</h2>

        {history.length === 0 ? (
          <p>No absence records found.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Status</th>
                <th>Batch</th>
              </tr>
            </thead>
            <tbody>
              {history.map((record, index) => (
                <tr key={index}>
                  <td>{record.date}</td>
                  <td className="absent">Absent</td>
                  <td>{record.batch}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  };

  const renderTests = () => {
    if (!selectedBatch) {
      return (
        <div className="batches-list">
          <h2>Select Batch to Enter Test Marks</h2>
          {data.batches.length === 0 ? (
            <p>No batches available</p>
          ) : (
            <ul>
              {data.batches.map(batch => (
                <li key={batch.id}>
                  <button 
                    onClick={() => setSelectedBatch(batch.id)} 
                    className="batch-button"
                  >
                    {batch.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    const batch = data.batches.find(b => b.id === selectedBatch);
    const students = getStudentsForBatch(selectedBatch);

    return (
      <div className="tests-section">
        <button onClick={() => setSelectedBatch(null)} className="back-button">
          ← Back to Batches
        </button>

        <h2>{batch?.name} - Test Marks</h2>

        <div className="test-info">
          <input
            type="text"
            placeholder="Test Name"
            value={testData.testName}
            onChange={(e) => setTestData({...testData, testName: e.target.value})}
          />
          <input
            type="number"
            placeholder="Total Marks"
            value={testData.totalMarks}
            onChange={(e) => setTestData({...testData, totalMarks: e.target.value})}
          />
        </div>

        <div className="marks-table">
          <table>
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Marks Obtained</th>
                <th>Out Of</th>
              </tr>
            </thead>
            <tbody>
              {students.map(student => (
                <tr key={student.id}>
                  <td>{student.name}</td>
                  <td>
                    <input
                      type="number"
                      value={testData.marks[student.id]?.obtained || ''}
                      onChange={(e) => setTestData({
                        ...testData,
                        marks: {
                          ...testData.marks,
                          [student.id]: {
                            ...testData.marks[student.id],
                            obtained: e.target.value,
                            total: testData.totalMarks
                          }
                        }
                      })}
                    />
                  </td>
                  <td>{testData.totalMarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="actions">
          <button 
            onClick={sendTestMarks}
            disabled={!testData.testName || !testData.totalMarks || isSending}
            className="send-button"
          >
            {isSending ? 'Sending...' : 'Send Test Results'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="App">
      {!initialized ? (
        <div className="loading-screen">
          <h2>Loading Attendance System...</h2>
          <div className="spinner"></div>
        </div>
      ) : (
        <>
          <header className="App-header">
            <h1>Attendance System</h1>
          </header>

          <main>
            <div className="tabs">
              <button
                className={selectedTab === 'attendance' ? 'active' : ''}
                onClick={() => setSelectedTab('attendance')}
              >
                Attendance
              </button>
              <button
                className={selectedTab === 'management' ? 'active' : ''}
                onClick={() => setSelectedTab('management')}
              >
                Management
              </button>
              <button
                className={selectedTab === 'history' ? 'active' : ''}
                onClick={() => setSelectedTab('history')}
              >
                History
              </button>
              <button
                className={selectedTab === 'tests' ? 'active' : ''}
                onClick={() => setSelectedTab('tests')}
              >
                Tests
              </button>
            </div>
            {/* Inside your return() statement */}
            <div className="progress-container">
              <div className="progress-bar">
                <div 
                  style={{ 
                    width: `${progress.total ? (progress.sent / progress.total) * 100 : 0}%`,
                    backgroundColor: progress.failed > 0 ? 'orange' : 'green',
                    height: '20px'
                  }} 
                />
              </div>
              <div className="progress-text">
                {progress.sent} sent • {progress.failed} failed • {progress.total - progress.sent - progress.failed} remaining
              </div>
            </div>


            {message && <div className="message">{message}</div>}

            {selectedTab === 'attendance' ? (
              !selectedBatch ? renderBatches() : renderAttendance()
            ) : selectedTab === 'management' ? (
              renderManagement()
            ) : selectedTab === 'history' ? (
              renderHistory()
            ) : (
              renderTests()
            )}
          </main>

          <footer className="app-footer">
            <p>© {new Date().getFullYear()} Developed by Misbahuddin Syed</p>
          </footer>
        </>
      )}
    </div>
  );
}

export default App;



