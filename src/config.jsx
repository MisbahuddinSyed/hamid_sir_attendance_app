// config.js
export const CLIENT_CONFIG = {
  // Change this to switch between clients
  currentClient: "client2", // Default client

  // List of all available clients
  clients: {
    client1: {
      name: "Client One",
      collections: {
        batches: "client1_batches",
        students: "client1_students",
        attendance: "client1_attendance"
      }
    },
    client2: {
      name: "Client Two",
      collections: {
        batches: "client2_batches",
        students: "client2_students",
        attendance: "client2_attendance"
      }
    },
    client3: {
      name: "Client Three",
      collections: {
        batches: "client3_batches",
        students: "client3_students",
        attendance: "client3_attendance"
      }
    },
    client4: {
      name: "Client Four",
      collections: {
        batches: "client4_batches",
        students: "client4_students",
        attendance: "client4_attendance"
      }
    },
    client5: {
      name: "Client Five",
      collections: {
        batches: "client5_batches",
        students: "client5_students",
        attendance: "client5_attendance"
      }
    }
    // Add more clients as needed
  }
};