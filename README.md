# University Technology Festival

A MERN-stack web application for managing a university technology festival, its events, and participant registrations.

## Live Demo

[Open the deployed website](https://university-tech-festival-drlm-o2tb5xch9-sakeena-manzoor.vercel.app/)

## GitHub Repository

[ university-tech-festival ](https://github.com/sakeena-manzoor/university-tech-festival)

## Technologies Used

- **Frontend:** React.js, Vite
- **Backend:** Node.js, Express.js
- **Database:** MongoDB
- **Authentication:** JSON Web Tokens (JWT)

## Main Features

- User registration and login
- Role-based access for participants, organizers, and administrators
- Festival and event management
- Event browsing and participant registration
- Admin dashboard and user management
- Festival schedule and timing management

## Test Accounts

| Role | Username / Email | Password |
|---|---|---|
| Administrator | `sakeenamanzoor300107@gmail.com` | `sakeena300107` |
| Organizer | `` | `merhrozmnzr@gmail.com` |`1111111111`|


## Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/sakeena-manzoor/university-tech-festival.git
cd university-tech-festival
```

### 2. Install dependencies

Install the root dependencies if required by the project setup, then install the client and server dependencies:

```bash
cd client
npm install
cd ../server
npm install
```

### 3. Configure environment variables

Create the required `.env` file(s) for the server using the variable names expected by the project. Add your own MongoDB connection string and JWT secret locally. Do not commit `.env` files.

### 4. Start the application

Run the backend and frontend using the development scripts defined in their respective `package.json` files.

## Project Purpose

This project was developed as part of the University Technology Festival coursework. It provides a web-based platform for organizing festival events and managing participant activities.
